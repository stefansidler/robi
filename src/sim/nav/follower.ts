/**
 * Pure-pursuit path follower. It outputs the same Intent a player's finger would (unit direction + magnitude
 * 0..1) for the robot controller to consume, so a rescued or bot-driven robot moves with exactly the same
 * motor model as a player-driven one.
 */
import { angleDiff, clamp, headingFromDir, lerp, smoothstep } from '../math';
import { robotTuning, TUNING } from '../tuning';
import type { Intent, RobotKind, V2 } from '../types';

export interface PathFollowerOptions {
  /** Whose speed / braking limits to plan with. Default 'vacuum'. */
  robot?: RobotKind;
  /** Cap on Intent.magnitude, 0..1. The rescue uses TUNING.rescue.speedScale. Default 1. */
  speedRatio?: number;
  /**
   * The controller's top-speed scale if the caller passes one to `steer` (battery slowdown, rescue roll).
   * Only the follower's braking math needs it; leave at 1 when the speed is limited via speedRatio.
   */
  speedScale?: number;
  /** Look-ahead distance in u at standstill; it grows by 0.25 u per u/s of speed. Default 0.6. */
  lookahead?: number;
  /** `done` once within this many u of the final point. Default 0.12. */
  arriveRadius?: number;
  /** `stuck` turns true after this many seconds without progress. Default 1.5. */
  stuckAfter?: number;
}

const LOOKAHEAD_PER_SPEED = 0.25;
/** Corners sharper than this (rad) slow the robot; at CORNER_FULL_ANGLE it crawls at CORNER_MIN_RATIO. */
const CORNER_MIN_ANGLE = 0.2;
const CORNER_FULL_ANGLE = 1.6;
const CORNER_MIN_RATIO = 0.22;
/** Corners farther ahead than this (u of path) do not matter yet. */
const CORNER_HORIZON = 1.6;
const CORNER_HOLD = 0.1;
/** Planned braking as a fraction of the robot's decel, so the controller can always keep up. */
const BRAKE_FRACTION = 0.55;
const END_SPEED = 0.4;
/** Never command less than this while driving: Intent magnitudes below TUNING.controller.deadZone mean "stop". */
const MIN_MAGNITUDE = 0.12;
/** The chord to the look-ahead point may cut a corner by at most this much (u) before we aim at the corner. */
const CLIP_DEPTH = 0.05;
/** A rounded corner may never cross the perpendicular at the exact end of the incoming leg. */
const CORNER_HANDOFF = 0.35;
const PROGRESS_STEP = 0.02;
const PROGRESS_ANGLE = 0.05;

/**
 * Follows a polyline (such as the output of findPath / pathFromField / pathToStation).
 *
 * Each frame call `update(x, z, heading, speed)` with the robot's pose and forward speed and feed the
 * returned Intent to the controller. The follower:
 * - aims at a look-ahead point that moves along the path and never skips past its end,
 * - aims at a corner first when the straight chord would cut it,
 * - slows for sharp corners and eases in to the final point (arrives, does not overshoot),
 * - never turns back to an earlier segment (progress is monotonic),
 * - reports `stuck` when the robot stops making progress so the caller can re-plan.
 */
export class PathFollower {
  private readonly intent: Intent = { dirX: 0, dirZ: 0, magnitude: 0 };
  private readonly aim: V2 = { x: 0, z: 0 };
  private readonly maxSpeed: number;
  private readonly brake: number;
  private readonly speedRatio: number;
  private readonly lookahead: number;
  private readonly arriveRadius: number;
  private readonly stuckAfter: number;

  private xs = new Float64Array(0);
  private zs = new Float64Array(0);
  /** cum[i] = path length from point 0 to point i. */
  private cum = new Float64Array(0);
  /** Turn angle (rad, 0..PI) and turn side (+1 / -1) at each interior vertex. */
  private turnAngle = new Float64Array(0);
  private turnSide = new Float64Array(0);
  private count = 0;
  private total = 0;
  private seg = 0;
  private progress = 0;
  private remainingLength = 0;
  private finished = true;
  private stuckTime = 0;
  private markProgress = 0;
  private markError = 0;

  constructor(path: readonly V2[], opts: PathFollowerOptions = {}) {
    const rt = robotTuning(opts.robot ?? 'vacuum');
    this.maxSpeed = rt.maxSpeed * (opts.speedScale ?? 1);
    this.brake = BRAKE_FRACTION * rt.decel * (opts.speedScale ?? 1);
    this.speedRatio = clamp(opts.speedRatio ?? 1, 0, 1);
    this.lookahead = opts.lookahead ?? 0.6;
    this.arriveRadius = opts.arriveRadius ?? 0.12;
    this.stuckAfter = opts.stuckAfter ?? 1.5;
    this.reset(path);
  }

  /** Start following a new path (points are copied; consecutive duplicates are dropped). An empty path is `done` at once. */
  reset(path: readonly V2[]): void {
    const n = path.length;
    this.xs = new Float64Array(n);
    this.zs = new Float64Array(n);
    let count = 0;
    for (const p of path) {
      if (count > 0 && Math.hypot(p.x - this.xs[count - 1], p.z - this.zs[count - 1]) < 1e-6)
        continue;
      this.xs[count] = p.x;
      this.zs[count] = p.z;
      count++;
    }
    this.count = count;
    this.cum = new Float64Array(count);
    this.turnAngle = new Float64Array(count);
    this.turnSide = new Float64Array(count);
    for (let i = 1; i < count; i++) {
      this.cum[i] =
        this.cum[i - 1] + Math.hypot(this.xs[i] - this.xs[i - 1], this.zs[i] - this.zs[i - 1]);
    }
    this.total = count > 0 ? this.cum[count - 1] : 0;
    for (let i = 1; i < count - 1; i++) {
      const ax = (this.xs[i] - this.xs[i - 1]) / (this.cum[i] - this.cum[i - 1]);
      const az = (this.zs[i] - this.zs[i - 1]) / (this.cum[i] - this.cum[i - 1]);
      const bx = (this.xs[i + 1] - this.xs[i]) / (this.cum[i + 1] - this.cum[i]);
      const bz = (this.zs[i + 1] - this.zs[i]) / (this.cum[i + 1] - this.cum[i]);
      const cross = ax * bz - az * bx;
      this.turnAngle[i] = Math.atan2(Math.abs(cross), ax * bx + az * bz);
      this.turnSide[i] = cross >= 0 ? 1 : -1;
    }
    this.seg = 0;
    this.progress = 0;
    this.remainingLength = this.total;
    this.finished = count === 0;
    this.stuckTime = 0;
    this.markProgress = -Infinity;
    this.markError = 0;
    this.aim.x = count > 0 ? this.xs[count - 1] : 0;
    this.aim.z = count > 0 ? this.zs[count - 1] : 0;
  }

  /** True once the robot has come within `arriveRadius` of the final point (stays true until `reset`). */
  get done(): boolean {
    return this.finished;
  }

  /** Path length (u) still ahead of the robot's progress; 0 when done. */
  get remaining(): number {
    return this.finished ? 0 : this.remainingLength;
  }

  /** The point the robot is currently steering toward (the look-ahead point, or the corner it must round first). Reused object. */
  get target(): V2 {
    return this.aim;
  }

  /** Seconds the robot has made no progress (neither along the path nor in turning toward it). */
  get stuckSeconds(): number {
    return this.stuckTime;
  }

  /** True when `stuckSeconds >= stuckAfter`: the caller should re-plan (or nudge the robot). */
  get stuck(): boolean {
    return this.stuckTime >= this.stuckAfter;
  }

  /**
   * One frame. `x, z, heading` are the robot's pose (heading convention of ../types), `speed` its signed
   * forward speed in u/s, `dt` the time since the last call (default TUNING.dt; only the stuck timer uses it).
   * Returns the Intent to give the controller: a unit direction toward the aim point and a magnitude in
   * 0..1 (never below the controller's dead zone while driving). The SAME object is returned every
   * call and overwritten by the next one; copy it if you need to keep it. When `done` the magnitude is 0.
   */
  update(x: number, z: number, heading: number, speed: number, dt: number = TUNING.dt): Intent {
    const out = this.intent;
    if (this.finished) return this.halt(out);
    const { xs, zs, cum, count } = this;
    const lastX = xs[count - 1];
    const lastZ = zs[count - 1];

    if (count === 1) {
      this.remainingLength = Math.hypot(lastX - x, lastZ - z);
    } else {
      let k = this.seg;
      for (;;) {
        const len = cum[k + 1] - cum[k];
        const u = ((x - xs[k]) * (xs[k + 1] - xs[k]) + (z - zs[k]) * (zs[k + 1] - zs[k])) / len;
        if (k < count - 2) {
          const dx = x - xs[k + 1];
          const dz = z - zs[k + 1];
          const nextLen = cum[k + 2] - cum[k + 1];
          const alongNext = (dx * (xs[k + 2] - xs[k + 1]) + dz * (zs[k + 2] - zs[k + 1])) / nextLen;
          // Near the vertex, hand over at the angle bisector: the chassis is now nearer to
          // the outgoing segment. Waiting for u >= len traps pure pursuit on acute turns.
          if (u >= len || (dx * dx + dz * dz <= CORNER_HANDOFF ** 2 && alongNext > len - u)) {
            k++;
            continue;
          }
        }
        this.progress = Math.max(this.progress, cum[k] + clamp(u, 0, len));
        break;
      }
      this.seg = k;
      this.remainingLength = this.total - this.progress;
    }

    const remaining = this.remainingLength;
    if (Math.hypot(lastX - x, lastZ - z) <= this.arriveRadius && remaining <= 1) {
      this.finished = true;
      this.stuckTime = 0;
      this.aim.x = lastX;
      this.aim.z = lastZ;
      return this.halt(out);
    }

    this.findAim(x, z, Math.abs(speed));
    let dx = this.aim.x - x;
    let dz = this.aim.z - z;
    let len = Math.hypot(dx, dz);
    if (len < 1e-6) {
      // Exactly on the aim point (only possible on a degenerate path): keep the current leg's direction.
      const k = count === 1 ? 0 : this.seg;
      dx = count === 1 ? 0 : xs[k + 1] - xs[k];
      dz = count === 1 ? 0 : zs[k + 1] - zs[k];
      len = Math.hypot(dx, dz) || 1;
    }
    out.dirX = dx / len;
    out.dirZ = dz / len;
    out.magnitude = this.magnitudeFor(remaining);

    const error = Math.abs(angleDiff(heading, headingFromDir(out.dirX, out.dirZ)));
    // A single-point path has no arc length: closing in on the point counts as progress instead.
    const advanced = count === 1 ? -remaining : this.progress;
    if (advanced - this.markProgress >= PROGRESS_STEP || this.markError - error >= PROGRESS_ANGLE) {
      this.markProgress = advanced;
      this.markError = error;
      this.stuckTime = 0;
    } else {
      this.stuckTime += dt;
    }
    return out;
  }

  private halt(out: Intent): Intent {
    out.dirX = 0;
    out.dirZ = 0;
    out.magnitude = 0;
    return out;
  }

  /** Choose the look-ahead aim point: on the path `lookahead` ahead, pulled back to a corner the chord would cut. */
  private findAim(x: number, z: number, speed: number): void {
    const { xs, zs, cum, count, aim } = this;
    if (count === 1) {
      aim.x = xs[0];
      aim.z = zs[0];
      return;
    }
    let reach = Math.min(this.progress + this.lookahead + LOOKAHEAD_PER_SPEED * speed, this.total);
    let j = this.seg;
    while (j < count - 2 && cum[j + 1] < reach) j++;
    const t = clamp((reach - cum[j]) / (cum[j + 1] - cum[j]), 0, 1);
    let tx = lerp(xs[j], xs[j + 1], t);
    let tz = lerp(zs[j], zs[j + 1], t);

    for (let guard = 0; guard < count; guard++) {
      const cx = tx - x;
      const cz = tz - z;
      const cl = Math.hypot(cx, cz);
      if (cl < 1e-6) break;
      let clip = -1;
      for (let v = this.seg + 1; v < count - 1 && cum[v] < reach - 1e-9; v++) {
        const wx = xs[v] - x;
        const wz = zs[v] - z;
        if (wx * cx + wz * cz <= 0) continue;
        // Distance by which the chord passes on the inner side of the corner (positive = it cuts the corner).
        const cut = (-this.turnSide[v] * (cx * wz - cz * wx)) / cl;
        if (cut > CLIP_DEPTH) {
          clip = v;
          break;
        }
      }
      if (clip < 0) break;
      tx = xs[clip];
      tz = zs[clip];
      reach = cum[clip];
    }
    aim.x = tx;
    aim.z = tz;
  }

  /** Magnitude 0..1: the speed cap, slowed by upcoming corners and by the approach to the final point. */
  private magnitudeFor(remaining: number): number {
    const { cum, count, maxSpeed, brake } = this;
    let allowed =
      END_SPEED + Math.sqrt(2 * brake * Math.max(0, remaining - 0.5 * this.arriveRadius));
    for (let v = this.seg + 1; v < count - 1; v++) {
      const d = cum[v] - this.progress;
      if (d > CORNER_HORIZON) break;
      const angle = this.turnAngle[v];
      if (angle <= CORNER_MIN_ANGLE) continue;
      const ratio = lerp(
        1,
        CORNER_MIN_RATIO,
        smoothstep((angle - CORNER_MIN_ANGLE) / (CORNER_FULL_ANGLE - CORNER_MIN_ANGLE)),
      );
      const vc = maxSpeed * ratio;
      const allow = Math.sqrt(vc * vc + 2 * brake * Math.max(0, d - CORNER_HOLD));
      if (allow < allowed) allowed = allow;
    }
    const floor = Math.min(MIN_MAGNITUDE, this.speedRatio);
    return clamp(Math.min(this.speedRatio, allowed / maxSpeed), floor, 1);
  }
}
