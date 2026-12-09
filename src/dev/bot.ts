import { stationApproach } from '../sim/geometry';
import {
  buildNavGrid,
  cellCenter,
  findPath,
  followRadius,
  lineOfSight,
  nearestWalkableIndex,
  pathLength,
  pathToStation,
  PathFollower,
  reachableFrom,
  stationField,
  type NavGrid,
} from '../sim/nav';
import { robotTuning, TUNING } from '../sim/tuning';
import type { Intent, MowMask, SimLevel, V2, WorldSnapshot } from '../sim/types';

const STOP: Intent = { dirX: 0, dirZ: 0, magnitude: 0 };
const ARRIVE = 0.035;

interface Destination {
  /** Walkable end of the A* route, then (for a fringe cell) a short collision-checked final approach. */
  via: V2;
  end: V2;
}

type Goal =
  | { kind: 'collect'; id: string }
  | { kind: 'strip'; index: number }
  | { kind: 'patch'; index: number }
  | { kind: 'dock' | 'leave-dock' };

function grassAt(m: MowMask, p: V2): number {
  const c = Math.floor((p.x - m.x0) / m.cell);
  const r = Math.floor((p.z - m.z0) / m.cell);
  return c >= 0 && c < m.cols && r >= 0 && r < m.rows ? r * m.cols + c : -1;
}

/**
 * Dev/test only. Call `world.setIntent(bot.next(world.snapshot))` before each *fixed* step.
 * The bot only sees level data and a snapshot: no World, debug hooks, event drain, or sim mutations.
 */
export class LevelBot {
  readonly maxSteps: number;
  private steps = 0;
  private readonly grid: NavGrid;
  private readonly home: Float32Array;
  private readonly reachable: Uint8Array;
  private readonly follower: PathFollower;
  private goal: Goal | null = null;
  private readonly radius: number;
  private strips: V2[] | null = null;
  private stripIndex = 0;
  private readonly grassGoals = new Map<number, Destination | null>();
  private stuckGoal = '';
  private retries = 0;
  private returning = false;
  private atSpawn = true;

  constructor(private readonly level: SimLevel) {
    this.maxSteps = TUNING.stepHz * (level.robot === 'vacuum' ? 120 : 360);
    this.radius = robotTuning(level.robot).radius;
    this.grid = buildNavGrid(level, followRadius(this.radius));
    this.home = stationField(this.grid, level.stations);
    this.reachable = reachableFrom(this.grid, [stationApproach(level.stations[0])]);
    this.follower = new PathFollower([], { robot: level.robot, arriveRadius: ARRIVE });
  }

  describe(s: WorldSnapshot): string {
    const r = s.robot;
    const p = s.progress;
    return (
      `${this.level.id}/${s.battery.mode}, ${s.time.toFixed(2)}s (${this.steps}/${this.maxSteps} steps), ${s.phase}, ` +
      `robot (${r.x.toFixed(2)}, ${r.z.toFixed(2)}), battery ${(100 * s.battery.level).toFixed(1)}%, ` +
      `items ${p.collected}/${p.total}, mown ${(100 * p.coverage).toFixed(2)}%, ` +
      `goal ${JSON.stringify(this.goal)}, lane waypoint ${this.stripIndex}/${this.strips?.length ?? 0}`
    );
  }

  next(s: WorldSnapshot): Intent {
    if (s.phase === 'celebrate') return STOP;
    if (++this.steps > this.maxSteps)
      throw new Error(`Playthrough budget exhausted: ${this.describe(s)}`);
    if (this.atSpawn) {
      const { park } = this.level.stations[0];
      if (s.phase === 'driving' && Math.hypot(s.robot.x - park.x, s.robot.z - park.z) < 1e-6) {
        // The real spawn waits for the first input before backing out; its park spot need not
        // be on the inflated navigation grid.
        return { dirX: -Math.sin(park.heading), dirZ: -Math.cos(park.heading), magnitude: 1 };
      }
      this.atSpawn = false;
    }
    if (s.phase !== 'driving' && s.phase !== 'goHome') {
      this.goal = null;
      this.returning = false;
      return STOP;
    }

    // Reserve was statically checked at Frequent/half speed. Turn home as soon as the low warning
    // comes on, irrespective of how enticing the next item or the unfinished strip looks.
    const home =
      s.progress.objectiveDone ||
      (s.battery.mode !== 'off' && s.battery.level <= TUNING.battery.lowAt);
    if (this.returning !== home) this.goal = null;
    this.returning = home;
    if (this.goal) {
      const goal = this.goal;
      if (goal.kind === 'collect' && s.collectibles.find((c) => c.id === goal.id)?.collected)
        this.goal = null;
      if (goal.kind === 'patch' && s.mow?.data[goal.index]) this.goal = null;
      if (this.goal && this.follower.stuck) {
        const key = JSON.stringify(goal);
        this.retries = key === this.stuckGoal ? this.retries + 1 : 1;
        this.stuckGoal = key;
        if (this.retries > 2) throw new Error(`Follower stuck: ${this.describe(s)}`);
        this.goal = null;
      } else if (this.goal && this.follower.done) {
        if (goal.kind === 'strip') this.stripIndex++;
        if (goal.kind === 'dock') this.leaveDock(s);
        else this.goal = null;
      }
    }
    if (!this.goal) {
      if (home) {
        const path = pathToStation(this.grid, this.home, s.robot, this.level.stations);
        if (!path) throw new Error(`No path home: ${this.describe(s)}`);
        this.start({ kind: 'dock' }, path);
      } else if (this.level.objective === 'collect') this.collect(s);
      else this.mow(s);
    }

    return this.follower.update(s.robot.x, s.robot.z, s.robot.heading, s.robot.speed);
  }

  private start(goal: Goal, path: V2[]): void {
    this.goal = goal;
    this.follower.reset(path);
  }

  private leaveDock(s: WorldSnapshot): void {
    // An objective can finish after undocking but before exiting the re-arm circle. Drive clear
    // of the open mouth, then return, exactly as the player would.
    const station = this.level.stations.find((d) => d.id === s.station?.id);
    if (!station) throw new Error(`No dock to re-arm: ${this.describe(s)}`);
    const outside = stationApproach(station, TUNING.station.approachRadius + this.grid.cell * 3);
    const route = findPath(this.grid, s.robot, outside);
    if (!route) throw new Error(`Cannot leave the dock: ${this.describe(s)}`);
    this.start({ kind: 'leave-dock' }, route);
  }

  private destination(x: number, z: number, reach: number): Destination | null {
    const j = nearestWalkableIndex(this.grid, x, z, reach + this.grid.clearance + this.grid.cell);
    if (j === -1 || !this.reachable[j]) return null;
    const via = cellCenter(this.grid, j);
    const dx = x - via.x;
    const dz = z - via.z;
    if (!lineOfSight(this.grid, via.x, via.z, x, z, 0.001)) return null;
    const d = Math.hypot(dx, dz);
    const safeReach = reach - ARRIVE - 0.01;
    if (d <= safeReach) return { via, end: via };
    const t = (d - safeReach) / d;
    const end = { x: via.x + dx * t, z: via.z + dz * t };
    return lineOfSight(this.grid, via.x, via.z, end.x, end.z, this.radius) ? { via, end } : null;
  }

  private route(from: V2, dest: Destination): V2[] | null {
    const path = findPath(this.grid, from, dest.via);
    if (path && dest.via !== dest.end) path.push(dest.end);
    return path;
  }

  private collect(s: WorldSnapshot): void {
    let best: { id: string; path: V2[]; length: number } | null = null;
    const uncollected = s.collectibles.filter((c) => !c.collected);
    const distance = (p: V2) => Math.hypot(p.x - s.robot.x, p.z - s.robot.z);
    const reach = this.radius + TUNING.collect.pickupExtra;
    for (const item of uncollected.sort((a, b) => distance(a) - distance(b))) {
      if (best && distance(item) - reach > best.length) break;
      const dest = this.destination(item.x, item.z, reach);
      const path = dest && this.route(s.robot, dest);
      if (!path) continue;
      const length = pathLength(path) + distance(path[0]);
      if (!best || length < best.length) best = { id: item.id, path, length };
    }
    if (!best)
      throw new Error(
        `No reachable collectible (${uncollected.map((c) => c.id).join(', ')}): ${this.describe(s)}`,
      );
    this.start({ kind: 'collect', id: best.id }, best.path);
  }

  private mowingStrips(m: MowMask): V2[] {
    const g = this.grid;
    const points: V2[] = [];
    // Parallel strips overlap slightly, alternate directions, and stop at each gap/obstacle.
    const stride = Math.max(1, Math.floor((1.7 * TUNING.mow.cutRadius) / g.cell));
    for (let r = 0, lane = 0; r < g.rows; r += stride, lane++) {
      let first: V2 | null = null;
      let last: V2 | null = null;
      for (let k = 0; k <= g.cols; k++) {
        if (k < g.cols) {
          const i = r * g.cols + (lane % 2 ? g.cols - 1 - k : k);
          const p = cellCenter(g, i);
          if (this.reachable[i] && m.mowable[grassAt(m, p)]) {
            first ??= p;
            last = p;
            continue;
          }
        }
        if (first && last) {
          points.push(first);
          if (first !== last) points.push(last);
        }
        first = last = null;
      }
    }
    return points;
  }

  private mow(s: WorldSnapshot): void {
    const m = s.mow;
    if (!m) throw new Error(`Missing lawn: ${this.describe(s)}`);
    this.strips ??= this.mowingStrips(m);
    if (this.stripIndex < this.strips.length) {
      const path = findPath(this.grid, s.robot, this.strips[this.stripIndex]);
      if (!path) throw new Error(`Disconnected mowing strip: ${this.describe(s)}`);
      this.start({ kind: 'strip', index: this.stripIndex }, path);
      return;
    }

    // Strips are interrupted by beds, detours and recharge trips. Tidy up actual remaining
    // mask cells, including fringes reachable by the blade but not by the robot centre.
    let best = -1;
    let near = Infinity;
    for (let i = 0; i < m.mowable.length; i++) {
      if (!m.mowable[i] || m.data[i]) continue;
      const x = m.x0 + ((i % m.cols) + 0.5) * m.cell;
      const z = m.z0 + (Math.floor(i / m.cols) + 0.5) * m.cell;
      const d = Math.hypot(s.robot.x - x, s.robot.z - z);
      if (d >= near) continue;
      if (!this.grassGoals.has(i))
        this.grassGoals.set(i, this.destination(x, z, TUNING.mow.cutRadius));
      if (!this.grassGoals.get(i)) continue;
      near = d;
      best = i;
    }
    const dest = this.grassGoals.get(best);
    const path = dest && this.route(s.robot, dest);
    if (!path) throw new Error(`No remaining grass within blade reach: ${this.describe(s)}`);
    this.start({ kind: 'patch', index: best }, path);
  }
}
