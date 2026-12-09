import { distToRectEdge, sdAll, stationApproach } from '../sim/geometry';
import { Mower } from '../sim/mow';
import {
  buildNavGrid,
  cellCenter,
  followRadius,
  lineOfSight,
  reachableFrom,
  reachableJoin,
  stationField,
  type NavGrid,
} from '../sim/nav';
import { robotTuning, TUNING } from '../sim/tuning';
import type { Collider, Rect, SimLevel, V2 } from '../sim/types';
import type { LevelDef } from './types';

export interface RescueSample extends V2 {
  reason: string;
  heading: number;
}

export interface LevelValidation {
  errors: string[];
  reachableCells: number;
  maxStationDistance: number;
  reserveDistance: number;
  estimatedRescueSeconds: number;
  rescueSamples: RescueSample[];
}

const coords = (p: V2) => `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`;

function validRect(r: Rect): boolean {
  return Object.values(r).every(Number.isFinite) && r.x1 > r.x0 && r.z1 > r.z0;
}

function validShape(c: Collider): boolean {
  return (
    Number.isFinite(c.x) &&
    Number.isFinite(c.z) &&
    (c.kind === 'circle'
      ? Number.isFinite(c.r) && c.r > 0
      : Number.isFinite(c.rot) &&
        Number.isFinite(c.hw) &&
        c.hw > 0 &&
        Number.isFinite(c.hd) &&
        c.hd > 0)
  );
}

/** Frequent mode, half-stick driving, including the very-low speed limit and partial-speed drain. */
export function slowDriverReserve(level: SimLevel): number {
  const b = TUNING.battery;
  const distancePerCharge = (speedRatio: number) =>
    (b.fullDriveSeconds.frequent * robotTuning(level.robot).maxSpeed * speedRatio) /
    (b.idleDrain + b.speedDrain * speedRatio);
  return (
    (b.lowAt - b.veryLowAt) * distancePerCharge(0.5) +
    b.veryLowAt * distancePerCharge(0.5 * b.veryLowSpeedScale)
  );
}

function withinReach(
  grid: NavGrid,
  visited: Uint8Array,
  x: number,
  z: number,
  reach: number,
): boolean {
  const col = Math.floor((x - grid.x0) / grid.cell);
  const row = Math.floor((z - grid.z0) / grid.cell);
  const span = Math.ceil(reach / grid.cell);
  for (let r = Math.max(row - span, 0); r <= Math.min(row + span, grid.rows - 1); r++) {
    for (let c = Math.max(col - span, 0); c <= Math.min(col + span, grid.cols - 1); c++) {
      if (!visited[r * grid.cols + c]) continue;
      const px = grid.x0 + (c + 0.5) * grid.cell;
      const pz = grid.z0 + (r + 0.5) * grid.cell;
      if (Math.hypot(px - x, pz - z) <= reach && lineOfSight(grid, px, pz, x, z, 0.001))
        return true;
    }
  }
  return false;
}

function marginPose(level: SimLevel, grid: NavGrid, p: V2, kind: 'edge' | 'obstacle'): V2 | null {
  const clear = (x: number, z: number) =>
    Math.min(distToRectEdge(level.bounds, x, z), sdAll(level.colliders, x, z));
  const radius = grid.radius;
  // Start at a reachable physical cell, approach the solid surface without ever crossing it.
  for (let k = 0; k < 8; k++) {
    const dx = Math.cos((k * Math.PI) / 4) * grid.cell * 2;
    const dz = Math.sin((k * Math.PI) / 4) * grid.cell * 2;
    let lo = 0;
    let hi = 1;
    if (clear(p.x + dx, p.z + dz) >= radius) continue;
    for (let j = 0; j < 12; j++) {
      const mid = (lo + hi) / 2;
      if (clear(p.x + mid * dx, p.z + mid * dz) >= radius + 0.003) lo = mid;
      else hi = mid;
    }
    const q = { x: p.x + lo * dx, z: p.z + lo * dz };
    const atEdge = distToRectEdge(level.bounds, q.x, q.z) <= sdAll(level.colliders, q.x, q.z);
    if (atEdge === (kind === 'edge') && lineOfSight(grid, p.x, p.z, q.x, q.z, radius)) return q;
  }
  return null;
}

/** Validate resolved geometry, not model origins. The first dock is the only player spawn. */
export function validateLevel(input: SimLevel | LevelDef): LevelValidation {
  const level = 'sim' in input ? input.sim : input;
  const { bounds, stations, colliders } = level;
  const rt = robotTuning(level.robot);
  const report: LevelValidation = {
    errors: [],
    reachableCells: 0,
    maxStationDistance: 0,
    reserveDistance: slowDriverReserve(level),
    estimatedRescueSeconds: 0,
    rescueSamples: [],
  };
  const fail = (why: string) => report.errors.push(`${level.id}: ${why}`);
  if (!validRect(bounds)) fail('invalid bounds');
  if (!stations.length) fail('no station');
  if (stations.some((s) => ![s.park.x, s.park.z, s.park.heading].every(Number.isFinite)))
    fail('invalid station park pose');
  if ([...colliders, ...(level.mow?.exclude ?? [])].some((c) => !validShape(c)))
    fail('invalid collider');
  if (level.mow) {
    const cell = level.mow.cell ?? TUNING.mow.cell;
    const finish = level.mow.finishAt ?? TUNING.mow.finishAt;
    if (
      !validRect(level.mow.area) ||
      !Number.isFinite(cell) ||
      cell <= 0 ||
      !(finish > 0 && finish <= 1)
    )
      fail('invalid lawn dimensions or finish threshold');
  }
  if (report.errors.length) return report;

  const physical = buildNavGrid(level, rt.radius, { margin: 0 });
  const follow = buildNavGrid(level, followRadius(rt.radius));
  const approaches = stations.map((s) => stationApproach(s));
  const visited = reachableFrom(physical, [approaches[0]]);
  const field = stationField(follow, stations);
  const clear = (p: V2) => Math.min(distToRectEdge(bounds, p.x, p.z), sdAll(colliders, p.x, p.z));
  const ids = new Set<string>();
  const checkId = (id: string) => {
    if (!id || ids.has(id)) fail(`missing or duplicate id "${id}"`);
    ids.add(id);
  };
  stations.forEach((s, i) => {
    checkId(s.id);
    const a = approaches[i];
    if (!(clear(s.park) >= rt.radius - 1e-8))
      fail(`${s.id} park overlaps geometry at ${coords(s.park)}`);
    if (!(clear(a) >= follow.clearance)) fail(`${s.id} approach lacks clearance at ${coords(a)}`);
    if (!lineOfSight(physical, a.x, a.z, s.park.x, s.park.z, rt.radius))
      fail(`${s.id} parking/undock lane is obstructed`);
    if (!withinReach(physical, visited, a.x, a.z, physical.cell))
      fail(`${s.id} approach unreachable from spawn at ${coords(a)}`);
  });

  // Erode by half the design corridor width: roomy areas that disconnect only after this
  // erosion require passing through a too-narrow bottleneck. Dock interiors need not be this wide.
  const wide = buildNavGrid(level, rt.radius * TUNING.design.minCorridorDiameters, { margin: 0 });
  let wideStart = -1;
  let nearSpawn = Infinity;
  for (let i = 0; i < visited.length; i++) {
    if (!visited[i] || !wide.walkable[i]) continue;
    const p = cellCenter(wide, i);
    const d = Math.hypot(p.x - approaches[0].x, p.z - approaches[0].z);
    if (d < nearSpawn) {
      nearSpawn = d;
      wideStart = i;
    }
  }
  if (wideStart === -1) fail('no space meets the minimum corridor width');
  else {
    const roomy = reachableFrom(wide, [cellCenter(wide, wideStart)]);
    const cut = wide.walkable.findIndex((w, i) => w === 1 && visited[i] === 1 && !roomy[i]);
    if (cut !== -1)
      fail(
        `narrow corridor to ${coords(cellCenter(wide, cut))}: needs ${TUNING.design.minCorridorDiameters} robot diameters`,
      );
  }

  const positions = new Set<string>();
  for (const item of [...level.collectibles, ...level.stars]) {
    checkId(item.id);
    const key = `${item.x},${item.z}`;
    if (positions.has(key)) fail(`overlapping item ${item.id} at ${coords(item)}`);
    positions.add(key);
    const reach =
      'kind' in item ? rt.radius + TUNING.collect.pickupExtra : TUNING.star.pickupRadius;
    if (!(clear(item) > 0)) fail(`${item.id} overlaps a collider or bounds at ${coords(item)}`);
    else if (!withinReach(physical, visited, item.x, item.z, reach))
      fail(`${item.id} unreachable without assists at ${coords(item)}`);
  }
  if (level.objective === 'collect' && !level.collectibles.length) fail('no collectibles');
  if (level.objective === 'mow') {
    if (!level.mow) fail('no lawn');
    else {
      const mower = new Mower(level);
      const m = mower.mask;
      let cuttable = 0;
      for (let i = 0; i < m.mowable.length; i++) {
        if (!m.mowable[i]) continue;
        const x = m.x0 + ((i % m.cols) + 0.5) * m.cell;
        const z = m.z0 + (Math.floor(i / m.cols) + 0.5) * m.cell;
        // Necessary static test allowing for sub-cell driving. Actual coverage is proven by the bot.
        if (withinReach(physical, visited, x, z, mower.cutRadius + physical.cell / Math.SQRT2))
          cuttable++;
      }
      if (!mower.mowableCells || cuttable < mower.finishAt * mower.mowableCells)
        fail(`insufficient reachable lawn: ${cuttable}/${mower.mowableCells} cells`);
    }
  }

  const best = new Map<string, { score: number; pos: V2 }>();
  const record = (key: string, score: number, pos: V2) => {
    if (!best.has(key) || score > best.get(key)!.score) best.set(key, { score, pos });
  };
  let noRoute: V2 | null = null;
  let fine: { grid: NavGrid; field: Float32Array } | null = null;
  for (let i = 0; i < visited.length; i++) {
    if (!visited[i]) continue;
    report.reachableCells++;
    const p = cellCenter(physical, i);
    let grid = follow;
    let dist = field;
    let j = Number.isFinite(field[i]) ? i : reachableJoin(grid, dist, p, rt.radius);
    if (j === -1) {
      // Same fallback as the rescue: a reachable pocket may only connect on the physical grid.
      if (!fine) {
        const grid = buildNavGrid(level, rt.radius, { cell: follow.cell / 2, margin: 0 });
        fine = { grid, field: stationField(grid, stations) };
      }
      grid = fine.grid;
      dist = fine.field;
      j = reachableJoin(grid, dist, p, rt.radius);
      if (j === -1) {
        noRoute ??= p;
        continue;
      }
    }
    const q = cellCenter(grid, j);
    // Account for snapping at both ends (the player's sub-cell position and the dock approach).
    const d = dist[j] + Math.hypot(p.x - q.x, p.z - q.z) + (physical.cell + grid.cell) / Math.SQRT2;
    report.maxStationDistance = Math.max(report.maxStationDistance, d);
    record('farthest', d, p);
    const quadrant = `${p.x < (bounds.x0 + bounds.x1) / 2 ? 'west' : 'east'}-${p.z < (bounds.z0 + bounds.z1) / 2 ? 'north' : 'south'}`;
    record(quadrant, d, p);
    const direct = Math.min(...approaches.map((a) => Math.hypot(a.x - p.x, a.z - p.z)));
    if (direct > TUNING.station.approachRadius) record('detour', d - direct, p);
    if (distToRectEdge(bounds, p.x, p.z) < rt.radius + physical.cell) record('edge', d, p);
    if (sdAll(colliders, p.x, p.z) < rt.radius + physical.cell) record('obstacle', d, p);
  }
  if (!report.reachableCells) fail('no reachable floor');
  if (noRoute)
    fail(`reachable floor has no collision-free join to a rescue route at ${coords(noRoute)}`);
  const where = best.get('farthest')?.pos;
  const at = where ? ` at ${coords(where)}` : '';
  if (report.maxStationDistance > report.reserveDistance)
    fail(
      `Frequent reserve exceeded${at}: ${report.maxStationDistance.toFixed(2)}u > ${report.reserveDistance.toFixed(2)}u`,
    );
  report.estimatedRescueSeconds =
    TUNING.rescue.asleepSeconds +
    1.5 * TUNING.station.parkSeconds +
    Math.PI / rt.turnRate +
    report.maxStationDistance / (rt.maxSpeed * TUNING.rescue.speedScale);
  if (report.estimatedRescueSeconds > TUNING.rescue.maxSeconds)
    fail(
      `estimated rescue exceeds ${TUNING.rescue.maxSeconds}s${at}: ${report.estimatedRescueSeconds.toFixed(2)}s`,
    );

  for (const [reason, { pos }] of best) {
    const p =
      reason === 'edge' || reason === 'obstacle'
        ? (marginPose(level, physical, pos, reason) ?? pos)
        : pos;
    if (report.rescueSamples.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < 0.001)) continue;
    const nearest = approaches.reduce((a, b) =>
      Math.hypot(p.x - a.x, p.z - a.z) <= Math.hypot(p.x - b.x, p.z - b.z) ? a : b,
    );
    // Face away, rather than giving the rescue an artificially favourable initial heading.
    report.rescueSamples.push({
      ...p,
      reason,
      heading: Math.atan2(p.x - nearest.x, p.z - nearest.z),
    });
  }
  return report;
}
