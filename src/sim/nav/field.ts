/**
 * Reachability and distance fields over a NavGrid: "which cells can reach a station", "how far is the
 * nearest station", and path extraction from that field without any search at runtime.
 */
import { stationApproach } from '../geometry';
import { headingFromDir } from '../math';
import type { StationSpec, V2 } from '../types';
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
import { alignPathEnd, smoothPath } from './search';

/** Source points are snapped to the nearest walkable cell within radius + margin + one cell. */
function snapSource(grid: NavGrid, p: V2): number {
  return nearestWalkableIndex(grid, p.x, p.z, grid.clearance + grid.cell);
}

/**
 * Flood fill: 1 for every walkable cell connected to any source (8-connected, no corner cutting), 0
 * elsewhere (walls, unreachable pockets). Sources snap to the nearest walkable cell; one that cannot snap
 * (inside a wall) is ignored. Index layout = grid.walkable.
 */
export function reachableFrom(grid: NavGrid, sources: readonly V2[]): Uint8Array {
  const { cols, rows, walkable } = grid;
  const mask = new Uint8Array(cols * rows);
  const stack = new Int32Array(cols * rows);
  let top = 0;
  for (const s of sources) {
    const i = snapSource(grid, s);
    if (i >= 0 && mask[i] === 0) {
      mask[i] = 1;
      stack[top++] = i;
    }
  }
  while (top > 0) {
    const cur = stack[--top];
    const col = cur % cols;
    const row = (cur - col) / cols;
    // 4-connectivity gives exactly the cells reachable by no-corner-cutting 8-connected moves.
    if (col > 0 && walkable[cur - 1] === 1 && mask[cur - 1] === 0) {
      mask[cur - 1] = 1;
      stack[top++] = cur - 1;
    }
    if (col < cols - 1 && walkable[cur + 1] === 1 && mask[cur + 1] === 0) {
      mask[cur + 1] = 1;
      stack[top++] = cur + 1;
    }
    if (row > 0 && walkable[cur - cols] === 1 && mask[cur - cols] === 0) {
      mask[cur - cols] = 1;
      stack[top++] = cur - cols;
    }
    if (row < rows - 1 && walkable[cur + cols] === 1 && mask[cur + cols] === 0) {
      mask[cur + cols] = 1;
      stack[top++] = cur + cols;
    }
  }
  return mask;
}

/**
 * Multi-source Dijkstra: for every cell the length (u) of the shortest 8-connected, no-corner-cutting
 * path to the nearest source (steps cost cell and cell * sqrt 2); Infinity for blocked and unreachable
 * cells. Sources snap like reachableFrom. Index layout = grid.walkable. Compute it once per level and
 * robot size (a few ms on 40 x 30 u). The values are 8-connected grid distances: they overestimate the
 * true shortest (any-angle) distance by at most about 8 %, never underestimate it.
 */
export function distanceField(grid: NavGrid, sources: readonly V2[]): Float32Array {
  const { cols, rows, walkable, cell } = grid;
  const dist = new Float64Array(cols * rows).fill(Infinity);
  const heap = new MinHeap();
  for (const s of sources) {
    const i = snapSource(grid, s);
    if (i >= 0 && dist[i] > 0) {
      dist[i] = 0;
      heap.push(0, 0, i);
    }
  }
  while (heap.size > 0) {
    const cur = heap.pop();
    const d = dist[cur];
    if (heap.lastKey > d) continue;
    const col = cur % cols;
    const row = (cur - col) / cols;
    for (let k = 0; k < 8; k++) {
      const nc = col + NEIGHBOR_DX[k];
      const nr = row + NEIGHBOR_DZ[k];
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const ni = nr * cols + nc;
      if (walkable[ni] === 0) continue;
      if (k >= 4 && (walkable[row * cols + nc] === 0 || walkable[nr * cols + col] === 0)) continue;
      const nd = d + NEIGHBOR_STEP[k] * cell;
      if (nd < dist[ni]) {
        dist[ni] = nd;
        heap.push(nd, 0, ni);
      }
    }
  }
  return Float32Array.from(dist);
}

const scratchCenter: V2 = { x: 0, z: 0 };

/**
 * Nearest reachable field cell the real chassis can drive straight to. Usually this is the
 * snapped cell. At a wall contact or in a pocket isolated by the planner's extra clearance,
 * the closest reachable center can be farther away. No crossing walls to rejoin a route.
 */
export function reachableJoin(
  grid: NavGrid,
  field: Float32Array,
  from: V2,
  radius: number,
): number {
  const joins = (i: number): boolean => {
    if (i < 0 || !Number.isFinite(field[i])) return false;
    const p = cellCenter(grid, i, scratchCenter);
    return lineOfSight(grid, from.x, from.z, p.x, p.z, radius);
  };
  const start = nearestWalkableIndex(grid, from.x, from.z);
  if (joins(start)) return start;
  let best = -1;
  let nearest = Infinity;
  for (let i = 0; i < field.length; i++) {
    if (!Number.isFinite(field[i])) continue;
    const p = cellCenter(grid, i, scratchCenter);
    const dist = (p.x - from.x) ** 2 + (p.z - from.z) ** 2;
    if (dist < nearest && joins(i)) {
      best = i;
      nearest = dist;
    }
  }
  return best;
}

/**
 * Distance (u) along the field from a world point to the nearest source: the field value of the nearest
 * walkable cell center within 2.5 cells PLUS the straight offset to that center (a conservative upper
 * bound; equal to the field value exactly at cell centers). Infinity when the point has no walkable cell
 * near it (inside a wall) or the cell is unreachable.
 */
export function distanceAt(grid: NavGrid, field: Float32Array, x: number, z: number): number {
  const i = nearestWalkableIndex(grid, x, z, 2.5 * grid.cell);
  if (i < 0) return Infinity;
  const v = field[i];
  if (v === Infinity) return Infinity;
  const c = cellCenter(grid, i, scratchCenter);
  return v + Math.hypot(c.x - x, c.z - z);
}

const DESCENT_EPS = 1e-5;
const TIE_EPS = 2e-4;
let lastStepDir = -1;

/**
 * One step downhill: the neighbouring cell on a shortest way to a source (the neighbour minimising
 * field + step cost, preferring to keep going the same way on ties); -1 at a source or on a broken field.
 * Sets `lastStepDir` to the neighbour index used.
 */
function stepDownhill(grid: NavGrid, field: Float32Array, cur: number, prevDir: number): number {
  const { cols, rows, walkable, cell } = grid;
  const col = cur % cols;
  const row = (cur - col) / cols;
  const v = field[cur];
  let best = -1;
  let bestDir = -1;
  let bestCost = Infinity;
  for (let k = 0; k < 8; k++) {
    const nc = col + NEIGHBOR_DX[k];
    const nr = row + NEIGHBOR_DZ[k];
    if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
    const ni = nr * cols + nc;
    if (walkable[ni] === 0) continue;
    if (k >= 4 && (walkable[row * cols + nc] === 0 || walkable[nr * cols + col] === 0)) continue;
    const fv = field[ni];
    if (!(fv < v - DESCENT_EPS)) continue;
    const cost = fv + NEIGHBOR_STEP[k] * cell;
    if (cost < bestCost - TIE_EPS || (cost <= bestCost + TIE_EPS && k === prevDir)) {
      best = ni;
      bestDir = k;
      bestCost = cost;
    }
  }
  lastStepDir = bestDir;
  return best;
}

/**
 * Walk downhill on a distance field from `from` to the nearest source and return the string-pulled
 * polyline (first point = the snapped start cell center, last = the source's cell center). No search, so
 * it is cheap: one cell step per 0.25 u plus smoothing. Null when `from` cannot be snapped (inside a
 * wall, farther than radius + margin + a cell from a walkable cell) or its cell is unreachable. `smooth:
 * false` returns the raw cell-center chain. The field must come from distanceField on the SAME grid.
 */
export function pathFromField(
  grid: NavGrid,
  field: Float32Array,
  from: V2,
  opts: { smooth?: boolean } = {},
): V2[] | null {
  let cur = snapSource(grid, from);
  if (cur < 0 || field[cur] === Infinity) return null;
  const cells: number[] = [cur];
  let prevDir = -1;
  while (field[cur] > 0) {
    const next = stepDownhill(grid, field, cur, prevDir);
    if (next < 0) return null;
    cells.push(next);
    cur = next;
    prevDir = lastStepDir;
  }
  const pts = cells.map((i) => cellCenter(grid, i));
  return opts.smooth === false ? pts : smoothPath(grid, pts);
}

const ARROW_MAX_STEPS = 255;
const arrowCells = new Int32Array(ARROW_MAX_STEPS + 1);
const arrowPoint: V2 = { x: 0, z: 0 };
const ARROW_MIN_DISTANCE = 0.2;

/**
 * World heading (radians, same convention as a robot's heading: forward = (sin h, cos h)) of the first leg
 * of the shortest way from (x, z) to the nearest source, for the HUD ground arrow. It walks the field
 * downhill (at most `lookahead` u of path, default unlimited, hard cap about 63 u) and aims at the
 * farthest of those cells that is in line of sight, i.e. the first leg of the string-pulled path, not the
 * field gradient (which is up to 22 degrees off). In open space that is exactly the straight line to the
 * source. Allocation-free, about 20-60 us. Null when the point cannot be snapped, is unreachable, sits on
 * a source, or the aim point is closer than 0.2 u (the caller should then point at the station itself).
 * Near corners the aim cell changes with the robot's cell, which moves the heading by up to about
 * cell / distance-to-corner radians, and it flips where two routes are equally long: low-pass it in
 * the caller (e.g. over 0.2 s) for a calm arrow.
 */
export function headingToward(
  grid: NavGrid,
  field: Float32Array,
  x: number,
  z: number,
  lookahead = Infinity,
  /** Receives the visible waypoint used for the heading, when a heading is returned. */
  target?: V2,
): number | null {
  const start = nearestWalkableIndex(grid, x, z, grid.clearance + grid.cell);
  if (start < 0) return null;
  const v0 = field[start];
  if (v0 === Infinity || v0 <= 0) return null;

  const maxSteps = Math.min(ARROW_MAX_STEPS, Math.max(1, Math.ceil(lookahead / grid.cell)));
  let count = 0;
  let cur = start;
  let prevDir = -1;
  arrowCells[count++] = cur;
  while (count <= maxSteps && field[cur] > 0) {
    const next = stepDownhill(grid, field, cur, prevDir);
    if (next < 0) break;
    arrowCells[count++] = next;
    cur = next;
    prevDir = lastStepDir;
  }
  if (count < 2) return null;

  // Relaxed clearance: the robot itself may be hugging a wall, inside the planning margin.
  const relaxed = 0.85 * grid.radius;
  let pick = 1;
  for (let i = count - 1; i >= 1; i--) {
    cellCenter(grid, arrowCells[i], arrowPoint);
    if (lineOfSight(grid, x, z, arrowPoint.x, arrowPoint.z, relaxed)) {
      pick = i;
      break;
    }
  }
  cellCenter(grid, arrowCells[pick], arrowPoint);
  const dx = arrowPoint.x - x;
  const dz = arrowPoint.z - z;
  if (Math.hypot(dx, dz) < ARROW_MIN_DISTANCE) return null;
  if (target) {
    target.x = arrowPoint.x;
    target.z = arrowPoint.z;
  }
  return headingFromDir(dx, dz);
}

/**
 * Distance field to the nearest of the given stations: sources are their approach points
 * (geometry.stationApproach), because a park spot itself sits inside the dock walls' margin.
 */
export function stationField(grid: NavGrid, stations: readonly StationSpec[]): Float32Array {
  return distanceField(
    grid,
    stations.map((st) => stationApproach(st)),
  );
}

/**
 * The rescue / bot route from `from` to the nearest station of a stationField: pathFromField, with the
 * last stretch re-aimed (alignPathEnd) so the path ends exactly on that station's approach point driving
 * along its park heading. Null when unreachable or `stations` is empty.
 */
export function pathToStation(
  grid: NavGrid,
  field: Float32Array,
  from: V2,
  stations: readonly StationSpec[],
): V2[] | null {
  if (stations.length === 0) return null;
  const path = pathFromField(grid, field, from);
  if (!path) return null;
  const tip = path[path.length - 1];
  let best = stations[0];
  let bestD = Infinity;
  const approach: V2 = { x: 0, z: 0 };
  for (const st of stations) {
    stationApproach(st, undefined, approach);
    const d = Math.hypot(approach.x - tip.x, approach.z - tip.z);
    if (d < bestD) {
      bestD = d;
      best = st;
    }
  }
  return alignPathEnd(grid, path, stationApproach(best), best.park.heading);
}
