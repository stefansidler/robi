/**
 * Navigation grid: a uniform occupancy grid over a level's bounds, inflated by the robot radius so that
 * a robot CENTER can travel through every walkable cell. Pure data + queries; no search here.
 *
 * Conventions: cell (col, row) covers x in [x0 + col * cell, x0 + (col + 1) * cell) and the same for z,
 * index = row * cols + col (row grows with +z, like MowMask). All distances are in u (see ../types).
 */
import { colliderBounds, distToRectEdge, sdCollider, segmentDistanceToCollider } from '../geometry';
import { TUNING } from '../tuning';
import type { Collider, Rect, SimLevel, V2 } from '../types';

/**
 * Plan FOLLOWED paths (rescue, autopilot, HUD arrow) on a grid built with `followRadius(robotRadius)`
 * instead of the plain radius. A string-pulled path touches the inflated obstacle boundary, and a robot
 * that follows it (turn-rate limited, cutting corners a little) would graze walls; the extra 15 % of the
 * radius plus the margin is the comfort gap that keeps real followers bump-free (see tests/unit/nav-follower).
 * Use the plain radius for questions about whether the robot CAN get somewhere (validator reachability).
 */
export const FOLLOW_RADIUS_SCALE = 1.15;

/** Inflation radius for grids that followed paths are planned on. */
export function followRadius(robotRadius: number): number {
  return robotRadius * FOLLOW_RADIUS_SCALE;
}

export interface NavGridOptions {
  /** Cell size in u. Default TUNING.nav.cell. */
  cell?: number;
  /** Extra clearance added to the radius. Default TUNING.nav.margin. */
  margin?: number;
  /** Additional temporary obstacles (e.g. a dynamic prop), treated exactly like level colliders. */
  extraColliders?: readonly Collider[];
}

/**
 * A built navigation grid. Treat as immutable; all fields are read-only data used by the other nav
 * functions, which all take the grid as their first argument.
 */
export interface NavGrid {
  readonly cols: number;
  readonly rows: number;
  /** Cell size in u. */
  readonly cell: number;
  /** World position of the corner of cell (0, 0) (= bounds.x0, bounds.z0). */
  readonly x0: number;
  readonly z0: number;
  /** Robot radius this grid was inflated by. */
  readonly radius: number;
  readonly margin: number;
  /** radius + margin: a cell is walkable when its center is at least this far from every obstacle. */
  readonly clearance: number;
  readonly bounds: Rect;
  /** 1 = a robot center may be at this cell's center, 0 = blocked. Index = row * cols + col. */
  readonly walkable: Uint8Array;
  /** Level colliders followed by `extraColliders`. */
  readonly obstacles: readonly Collider[];
  /** World AABB (x0, z0, x1, z1) of each obstacle, 4 numbers per obstacle (not inflated). */
  readonly obstacleBounds: Float64Array;
}

/** Neighbour offsets: 4 orthogonal moves first, then 4 diagonals. Shared by all searches. */
export const NEIGHBOR_DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
export const NEIGHBOR_DZ = [0, 0, 1, -1, 1, -1, 1, -1] as const;
/** Step length in cells for each neighbour (1 or sqrt 2). */
export const NEIGHBOR_STEP = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2] as const;

const EPS = 1e-9;

/**
 * Rasterize a level into a grid for a robot of the given collision `radius`. A cell is walkable iff its
 * center is at least `radius + margin` from every obstacle and from the edge of the bounds. Cost is
 * proportional to the cells the inflated obstacles cover (about 1 ms for 40 x 30 u with ~100 colliders).
 */
export function buildNavGrid(
  level: Pick<SimLevel, 'bounds' | 'colliders'>,
  radius: number,
  opts: NavGridOptions = {},
): NavGrid {
  const cell = opts.cell ?? TUNING.nav.cell;
  const margin = opts.margin ?? TUNING.nav.margin;
  const clearance = radius + margin;
  const b = level.bounds;
  const cols = Math.max(1, Math.ceil((b.x1 - b.x0) / cell - EPS));
  const rows = Math.max(1, Math.ceil((b.z1 - b.z0) / cell - EPS));
  const obstacles = opts.extraColliders
    ? [...level.colliders, ...opts.extraColliders]
    : [...level.colliders];

  const walkable = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    const z = b.z0 + (row + 0.5) * cell;
    if (z - b.z0 < clearance - EPS || b.z1 - z < clearance - EPS) continue;
    for (let col = 0; col < cols; col++) {
      const x = b.x0 + (col + 0.5) * cell;
      if (x - b.x0 >= clearance - EPS && b.x1 - x >= clearance - EPS)
        walkable[row * cols + col] = 1;
    }
  }

  const obstacleBounds = new Float64Array(obstacles.length * 4);
  const box: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
  for (let i = 0; i < obstacles.length; i++) {
    const c = obstacles[i];
    colliderBounds(c, box);
    obstacleBounds[i * 4] = box.x0;
    obstacleBounds[i * 4 + 1] = box.z0;
    obstacleBounds[i * 4 + 2] = box.x1;
    obstacleBounds[i * 4 + 3] = box.z1;

    const c0 = Math.max(0, Math.floor((box.x0 - clearance - b.x0) / cell));
    const c1 = Math.min(cols - 1, Math.floor((box.x1 + clearance - b.x0) / cell));
    const r0 = Math.max(0, Math.floor((box.z0 - clearance - b.z0) / cell));
    const r1 = Math.min(rows - 1, Math.floor((box.z1 + clearance - b.z0) / cell));
    for (let row = r0; row <= r1; row++) {
      const z = b.z0 + (row + 0.5) * cell;
      for (let col = c0; col <= c1; col++) {
        const idx = row * cols + col;
        if (walkable[idx] === 0) continue;
        if (sdCollider(c, b.x0 + (col + 0.5) * cell, z) < clearance - EPS) walkable[idx] = 0;
      }
    }
  }

  return {
    cols,
    rows,
    cell,
    x0: b.x0,
    z0: b.z0,
    radius,
    margin,
    clearance,
    bounds: { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 },
    walkable,
    obstacles,
    obstacleBounds,
  };
}

/** Index of the cell containing the point, or -1 outside the grid. */
export function cellIndex(grid: NavGrid, x: number, z: number): number {
  const col = Math.floor((x - grid.x0) / grid.cell);
  const row = Math.floor((z - grid.z0) / grid.cell);
  if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return -1;
  return row * grid.cols + col;
}

/** World position of a cell's center. Pass `out` to avoid allocating. */
export function cellCenter(grid: NavGrid, index: number, out: V2 = { x: 0, z: 0 }): V2 {
  const col = index % grid.cols;
  const row = (index - col) / grid.cols;
  out.x = grid.x0 + (col + 0.5) * grid.cell;
  out.z = grid.z0 + (row + 0.5) * grid.cell;
  return out;
}

/** True when the cell containing the point is walkable (false outside the grid). */
export function isWalkable(grid: NavGrid, x: number, z: number): boolean {
  const i = cellIndex(grid, x, z);
  return i >= 0 && grid.walkable[i] === 1;
}

/**
 * Index of the walkable cell whose center is closest (Euclidean) to the point, within `maxDist` u; -1 when
 * there is none. Ties go to the lowest index, so results are deterministic. Points outside the grid
 * are measured from where they are, not from their clamped position.
 */
export function nearestWalkableIndex(
  grid: NavGrid,
  x: number,
  z: number,
  maxDist = Infinity,
): number {
  const { cols, rows, cell, walkable } = grid;
  let c0 = Math.floor((x - grid.x0) / cell);
  let r0 = Math.floor((z - grid.z0) / cell);
  c0 = c0 < 0 ? 0 : c0 >= cols ? cols - 1 : c0;
  r0 = r0 < 0 ? 0 : r0 >= rows ? rows - 1 : r0;
  const maxRing = Math.max(cols, rows);
  let best = -1;
  let bestD = Infinity;

  const test = (row: number, col: number): void => {
    const idx = row * cols + col;
    if (walkable[idx] === 0) return;
    const d = Math.hypot(grid.x0 + (col + 0.5) * cell - x, grid.z0 + (row + 0.5) * cell - z);
    if (d < bestD - EPS || (d <= bestD + EPS && idx < best)) {
      bestD = d;
      best = idx;
    }
  };

  for (let k = 0; k <= maxRing; k++) {
    // Nothing in ring k can be closer than (k - 0.5) cells to a point inside the start cell.
    const lower = (k - 0.5) * cell;
    if (lower > bestD + EPS || lower > maxDist + EPS) break;
    const rLo = r0 - k;
    const rHi = r0 + k;
    const cLo = c0 - k;
    const cHi = c0 + k;
    for (let row = Math.max(rLo, 0); row <= Math.min(rHi, rows - 1); row++) {
      if (row === rLo || row === rHi) {
        for (let col = Math.max(cLo, 0); col <= Math.min(cHi, cols - 1); col++) test(row, col);
      } else {
        if (cLo >= 0) test(row, cLo);
        if (cHi < cols) test(row, cHi);
      }
    }
  }
  return best >= 0 && bestD <= maxDist + EPS ? best : -1;
}

/**
 * Center of the walkable cell nearest to a point (snap a point that sits inside the inflated margin, e.g.
 * a robot hugging a wall, a crumb next to a wall or a park spot, back onto the grid). Null when no walkable
 * cell lies within `maxDist` u (default: unlimited). Ties go to the lowest cell index.
 */
export function nearestWalkable(
  grid: NavGrid,
  x: number,
  z: number,
  maxDist = Infinity,
  out: V2 = { x: 0, z: 0 },
): V2 | null {
  const i = nearestWalkableIndex(grid, x, z, maxDist);
  return i < 0 ? null : cellCenter(grid, i, out);
}

/**
 * True when a robot of radius `clearance` (default: this grid's radius + half its margin) can drive the
 * straight segment A-B: both ends stay at least `clearance` inside the bounds and the segment stays at
 * least `clearance` from every obstacle. Exact (uses geometry.segmentDistanceToCollider), not grid-based.
 */
export function lineOfSight(
  grid: NavGrid,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  clearance = grid.radius + grid.margin * 0.5,
): boolean {
  const need = clearance - EPS;
  if (distToRectEdge(grid.bounds, ax, az) < need || distToRectEdge(grid.bounds, bx, bz) < need) {
    return false;
  }
  const sx0 = Math.min(ax, bx) - clearance;
  const sx1 = Math.max(ax, bx) + clearance;
  const sz0 = Math.min(az, bz) - clearance;
  const sz1 = Math.max(az, bz) + clearance;
  const ob = grid.obstacleBounds;
  const list = grid.obstacles;
  for (let i = 0; i < list.length; i++) {
    const o = i * 4;
    if (sx1 < ob[o] || sx0 > ob[o + 2] || sz1 < ob[o + 1] || sz0 > ob[o + 3]) continue;
    if (segmentDistanceToCollider(ax, az, bx, bz, list[i]) < need) return false;
  }
  return true;
}
