/**
 * Grid path search: A* over the walkable cells of a NavGrid plus string-pulling smoothing.
 * Deterministic: neighbour order, tie-breaking and snapping are all fixed, so equal inputs give
 * bit-identical paths on every run.
 */
import { dirFromHeading } from '../math';
import type { V2 } from '../types';
import { MinHeap } from './heap';
import {
  NEIGHBOR_DX,
  NEIGHBOR_DZ,
  NEIGHBOR_STEP,
  cellCenter,
  lineOfSight,
  nearestWalkableIndex,
} from './grid';
import type { NavGrid } from './grid';

export interface FindPathOptions {
  /**
   * How far (u) the goal may sit from the nearest walkable cell center and still be snapped to it.
   * Default: the grid's radius + margin, so a goal inside even a thin wall is unreachable (null). Pass
   * a larger value for goals that legitimately sit next to a wall (a crumb, a collectible).
   */
  goalTolerance?: number;
  /** Same for the start point. Default radius + margin + one cell (a robot hugging a wall always snaps). */
  startTolerance?: number;
  /** false returns the raw 8-connected cell-center path (debug and tests). Default true. */
  smooth?: boolean;
}

/** Length (u) of a polyline; 0 for fewer than two points. */
export function pathLength(path: readonly V2[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) {
    len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  }
  return len;
}

/**
 * Shortest path for a robot CENTER from `from` to `to` on the grid. Both ends are snapped to the nearest
 * walkable cell center, so the polyline starts and ends at cell centers (a single point when both snap to
 * the same cell). The path is string-pulled: every segment keeps at least radius + margin / 2 from all
 * obstacles and stays inside the bounds. Returns null when either end cannot be snapped (see the
 * options) or the goal is not connected to the start. Cost: one A* run, a few ms on a 40 x 30 u level;
 * for many queries to the same targets use distanceField + pathFromField instead.
 */
export function findPath(grid: NavGrid, from: V2, to: V2, opts: FindPathOptions = {}): V2[] | null {
  const start = nearestWalkableIndex(
    grid,
    from.x,
    from.z,
    opts.startTolerance ?? grid.clearance + grid.cell,
  );
  if (start < 0) return null;
  const goal = nearestWalkableIndex(grid, to.x, to.z, opts.goalTolerance ?? grid.clearance);
  if (goal < 0) return null;
  const cells = searchCells(grid, start, goal);
  if (!cells) return null;
  const pts = cells.map((i) => cellCenter(grid, i));
  return opts.smooth === false ? pts : smoothPath(grid, pts);
}

/** A* between two walkable cells; the cell indices from start to goal, or null when not connected. */
function searchCells(grid: NavGrid, start: number, goal: number): number[] | null {
  if (start === goal) return [start];
  const { cols, rows, walkable } = grid;
  const count = cols * rows;
  const g = new Float64Array(count).fill(Infinity);
  const parent = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  const goalCol = goal % cols;
  const goalRow = (goal - goalCol) / cols;
  const heap = new MinHeap();

  // Octile distance in cells: exact for 8-connected moves on an empty grid, hence admissible and consistent.
  const h = (col: number, row: number): number => {
    const dx = Math.abs(col - goalCol);
    const dz = Math.abs(row - goalRow);
    return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz);
  };

  const startCol = start % cols;
  g[start] = 0;
  heap.push(Math.round(h(startCol, (start - startCol) / cols) * 1e6), 0, start);

  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur] === 1) continue;
    closed[cur] = 1;
    if (cur === goal) {
      const cells: number[] = [];
      for (let i = goal; i >= 0; i = parent[i]) cells.push(i);
      return cells.reverse();
    }
    const col = cur % cols;
    const row = (cur - col) / cols;
    const gCur = g[cur];
    for (let k = 0; k < 8; k++) {
      const nc = col + NEIGHBOR_DX[k];
      const nr = row + NEIGHBOR_DZ[k];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const ni = nr * cols + nc;
      if (walkable[ni] === 0 || closed[ni] === 1) continue;
      // No corner cutting: a diagonal needs both orthogonal neighbours free.
      if (k >= 4 && (walkable[row * cols + nc] === 0 || walkable[nr * cols + col] === 0)) continue;
      const ng = gCur + NEIGHBOR_STEP[k];
      if (ng < g[ni] - 1e-9) {
        g[ni] = ng;
        parent[ni] = cur;
        // Rounded keys make equal-cost ties exact; among them the deeper node (larger g) goes first.
        heap.push(Math.round((ng + h(nc, nr)) * 1e6), -ng, ni);
      }
    }
  }
  return null;
}

/**
 * String pulling: from each anchor jump to the farthest later point that is in line of sight with
 * clearance radius + margin / 2 (see lineOfSight). Never longer than the input; the next raw step is always
 * accepted, so a valid raw path stays valid. Returns fresh points.
 */
export function smoothPath(grid: NavGrid, pts: readonly V2[]): V2[] {
  const n = pts.length;
  const out: V2[] = [];
  if (n === 0) return out;
  out.push({ x: pts[0].x, z: pts[0].z });
  let i = 0;
  while (i < n - 1) {
    let j = n - 1;
    while (j > i + 1 && !lineOfSight(grid, pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--;
    out.push({ x: pts[j].x, z: pts[j].z });
    i = j;
  }
  return out;
}

/**
 * Re-shape the end of a path so the robot ARRIVES at `end` driving along `heading` (e.g. a station's
 * approach point and park heading, so it reaches the dock mouth squarely instead of at an angle). The
 * last stretch becomes a straight lead-in of up to `leadIn` u (shortened while it is blocked, at least
 * 0.4 u) ending exactly at `end`; earlier points are kept. Returns the path unchanged (copied) when
 * `end` cannot be joined that way (blocked lead-in, path start already inside the lead-in). Pure.
 */
export function alignPathEnd(
  grid: NavGrid,
  path: readonly V2[],
  end: V2,
  heading: number,
  leadIn = 1.2,
): V2[] {
  const unchanged = path.map((p) => ({ x: p.x, z: p.z }));
  const dir = dirFromHeading(heading);
  let length = leadIn;
  let qx = 0;
  let qz = 0;
  let found = false;
  while (length >= 0.4 - 1e-9) {
    qx = end.x - dir.x * length;
    qz = end.z - dir.z * length;
    if (lineOfSight(grid, qx, qz, end.x, end.z)) {
      found = true;
      break;
    }
    length *= 0.7;
  }
  if (!found) return unchanged;

  let last = path.length - 1;
  while (last >= 0 && Math.hypot(path[last].x - end.x, path[last].z - end.z) < length) last--;
  for (; last >= 0; last--) {
    if (!lineOfSight(grid, path[last].x, path[last].z, qx, qz)) continue;
    const result = unchanged.slice(0, last + 1);
    result.push({ x: qx, z: qz }, { x: end.x, z: end.z });
    return result;
  }
  return unchanged;
}
