/**
 * Auto-driven station paths: the eased curve from any pose onto a station's park pose (final dock,
 * recharge) and the straight reverse back out. Pure; sampling allocates nothing. Which poses a station
 * may capture, and the stations themselves, live in ./station.ts.
 */
import { distToRectEdge, sdCollider, stationApproach } from './geometry';
import { angleDiff, clamp, headingFromDir, smoothstep, wrapAngle } from './math';
import { TUNING } from './tuning';
import type { Collider, Rect, StationSpec, V2 } from './types';

/** The pose an auto-driven path is sampled at. */
export interface Pose {
  x: number;
  z: number;
  heading: number;
  /** Signed speed along the heading (u/s); negative while reversing. */
  speed: number;
}

/** Where a path ends: a station's park pose. */
export interface ParkTarget {
  x: number;
  z: number;
  heading: number;
}

/**
 * A cubic Hermite path P(s), s in 0..1, from the start pose to the park pose, traversed with an eased
 * s(u) (u = t / duration) that starts at the robot's incoming speed and arrives at rest.
 */
export interface ParkCurve {
  duration: number;
  x0: number;
  z0: number;
  heading0: number;
  x1: number;
  z1: number;
  heading1: number;
  /** Hermite tangents (per unit s) at the start and the end. */
  m0x: number;
  m0z: number;
  m1x: number;
  m1z: number;
  /** s'(0): s(u) = slope * (u^3 - 2u^2 + u) + 3u^2 - 2u^3, monotone for slope in 0..3, s'(1) = 0. */
  slope: number;
  /** Robot heading minus path tangent at the start; fades out so the heading ends at the park heading. */
  offset: number;
}

export function createParkCurve(): ParkCurve {
  return {
    duration: 1,
    x0: 0,
    z0: 0,
    heading0: 0,
    x1: 0,
    z1: 0,
    heading1: 0,
    m0x: 0,
    m0z: 0,
    m1x: 0,
    m1z: 0,
    slope: 0,
    offset: 0,
  };
}

/** Heading error beyond which the path leaves the robot heading and heads straight for the park spot. */
const BEND_FROM = 1.0;
const BEND_TO = 2.2;
/** Fraction of the duration over which the robot heading blends onto the path tangent. */
const HEADING_BLEND = 0.7;
/**
 * Curve shapes, nicest first: Hermite start/end tangent lengths as multiples of the distance to the
 * park spot. A longer end tangent squares the curve up with the dock axis earlier (needed to thread
 * the opening from the flanks); later entries are only tried when earlier ones are blocked.
 */
const VARIANTS = [
  { start: 1.0, end: 1.0 },
  { start: 1.0, end: 1.7 },
  { start: 0.7, end: 2.4 },
  { start: 0.5, end: 3.0 },
] as const;
const SAMPLES = 32;
const CLEAR_TOLERANCE = 0.01;

/** Number of different curve shapes `planParkCurve` can produce for one pose (see `variant`). */
export const PARK_VARIANTS = VARIANTS.length;

/**
 * Plan the curve from the robot pose (x, z, heading, speed) to `park`.
 * Works from any pose and heading: a robot facing away from the dock bends its path toward it and
 * swings its heading around instead of looping. `variant` picks one of PARK_VARIANTS shapes.
 */
export function planParkCurve(
  x: number,
  z: number,
  heading: number,
  speed: number,
  park: ParkTarget,
  out: ParkCurve = createParkCurve(),
  variant = 0,
): ParkCurve {
  const dx = park.x - x;
  const dz = park.z - z;
  const dist = Math.hypot(dx, dz);
  const p = TUNING.station.parkSeconds;
  const turn = Math.abs(angleDiff(heading, park.heading));
  const duration = p * (0.65 + 0.35 * Math.min(1, dist / 1.2)) + 0.5 * p * (turn / Math.PI);
  const v0 = Math.max(0, speed);

  let startAngle = heading;
  if (dist > 1e-3) {
    const phi = angleDiff(heading, headingFromDir(dx, dz));
    startAngle += phi * smoothstep((Math.abs(phi) - BEND_FROM) / (BEND_TO - BEND_FROM));
  }
  const shape = VARIANTS[variant % VARIANTS.length];
  const m0 = Math.max(shape.start * dist, (v0 * duration) / 3);
  const m1 = shape.end * dist;

  out.duration = duration;
  out.x0 = x;
  out.z0 = z;
  out.heading0 = heading;
  out.x1 = park.x;
  out.z1 = park.z;
  out.heading1 = park.heading;
  out.m0x = Math.sin(startAngle) * m0;
  out.m0z = Math.cos(startAngle) * m0;
  out.m1x = Math.sin(park.heading) * m1;
  out.m1z = Math.cos(park.heading) * m1;
  out.slope = m0 > 1e-9 ? clamp((v0 * duration) / m0, 0, 3) : 0;
  out.offset = angleDiff(startAngle, heading);
  return out;
}

/** Path position for s in 0..1 (cubic Hermite). */
function hermite(c: ParkCurve, s: number, out: V2): void {
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  out.x = h00 * c.x0 + h10 * c.m0x + h01 * c.x1 + h11 * c.m1x;
  out.z = h00 * c.z0 + h10 * c.m0z + h01 * c.z1 + h11 * c.m1z;
}

/** Path derivative dP/ds. */
function hermiteTangent(c: ParkCurve, s: number, out: V2): void {
  const s2 = s * s;
  const d00 = 6 * s2 - 6 * s;
  const d10 = 3 * s2 - 4 * s + 1;
  const d01 = -6 * s2 + 6 * s;
  const d11 = 3 * s2 - 2 * s;
  out.x = d00 * c.x0 + d10 * c.m0x + d01 * c.x1 + d11 * c.m1x;
  out.z = d00 * c.z0 + d10 * c.m0z + d01 * c.z1 + d11 * c.m1z;
}

function ease(c: ParkCurve, u: number): number {
  return c.slope * (u * u * u - 2 * u * u + u) + 3 * u * u - 2 * u * u * u;
}

function easeRate(c: ParkCurve, u: number): number {
  return c.slope * (3 * u * u - 4 * u + 1) + 6 * u - 6 * u * u;
}

const scratchPos: V2 = { x: 0, z: 0 };
const scratchTan: V2 = { x: 0, z: 0 };

/**
 * Pose on the curve `t` seconds after it started. Returns true once the curve has arrived: then `out`
 * is exactly the park pose at rest.
 */
export function sampleParkCurve(c: ParkCurve, t: number, out: Pose): boolean {
  if (t >= c.duration) {
    out.x = c.x1;
    out.z = c.z1;
    out.heading = wrapAngle(c.heading1);
    out.speed = 0;
    return true;
  }
  const u = clamp(t / c.duration, 0, 1);
  const s = ease(c, u);
  hermite(c, s, scratchPos);
  hermiteTangent(c, s, scratchTan);
  const speed2 = scratchTan.x * scratchTan.x + scratchTan.z * scratchTan.z;
  const tangent = speed2 > 1e-12 ? headingFromDir(scratchTan.x, scratchTan.z) : c.heading1;
  out.x = scratchPos.x;
  out.z = scratchPos.z;
  out.heading = wrapAngle(tangent + c.offset * (1 - smoothstep(u / HEADING_BLEND)));
  const pathSpeed = (Math.sqrt(speed2) * easeRate(c, u)) / c.duration;
  out.speed = pathSpeed * Math.cos(angleDiff(out.heading, tangent));
  return false;
}

/**
 * Is the curve free of the given colliders and inside `bounds` for a robot of `radius`?
 * A park pose that itself overlaps something (a badly authored station) is tolerated by exactly that much.
 */
export function parkCurveClear(
  c: ParkCurve,
  colliders: readonly Collider[],
  radius: number,
  bounds: Rect,
): boolean {
  const allowed = Math.min(0, clearanceAt(c.x1, c.z1, colliders, radius, bounds)) - CLEAR_TOLERANCE;
  for (let k = 0; k < SAMPLES; k++) {
    hermite(c, ease(c, k / SAMPLES), scratchPos);
    if (clearanceAt(scratchPos.x, scratchPos.z, colliders, radius, bounds) < allowed) return false;
  }
  return true;
}

/** Smallest gap between the robot circle and any collider or the bounds edge (negative = overlapping). */
function clearanceAt(
  x: number,
  z: number,
  colliders: readonly Collider[],
  radius: number,
  bounds: Rect,
): number {
  let gap = distToRectEdge(bounds, x, z) - radius;
  for (const c of colliders) {
    const d = sdCollider(c, x, z) - radius;
    if (d < gap) gap = d;
  }
  return gap;
}

/**
 * Plan the first curve variant that is clear of `colliders`/`bounds` into `out`.
 * Returns false when none is clear (`out` then holds the last variant tried).
 */
export function planClearParkCurve(
  x: number,
  z: number,
  heading: number,
  speed: number,
  park: ParkTarget,
  colliders: readonly Collider[],
  radius: number,
  bounds: Rect,
  out: ParkCurve,
): boolean {
  for (let variant = 0; variant < PARK_VARIANTS; variant++) {
    planParkCurve(x, z, heading, speed, park, out, variant);
    if (parkCurveClear(out, colliders, radius, bounds)) return true;
  }
  return false;
}

/** A straight, eased reverse out of a station. */
export interface UndockPlan {
  duration: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  heading: number;
}

export function createUndockPlan(): UndockPlan {
  return { duration: 1, x0: 0, z0: 0, x1: 0, z1: 0, heading: 0 };
}

/**
 * Reverse straight back along the dock axis from the robot's pose (normally the park pose) to
 * `stationApproach(station, distance)`, heading unchanged.
 */
export function planUndock(
  station: StationSpec,
  x: number,
  z: number,
  heading: number,
  distance: number = TUNING.station.undockDistance,
  out: UndockPlan = createUndockPlan(),
): UndockPlan {
  const end = stationApproach(station, distance, scratchPos);
  out.duration = TUNING.station.undockSeconds;
  out.x0 = x;
  out.z0 = z;
  out.x1 = end.x;
  out.z1 = end.z;
  out.heading = heading;
  return out;
}

/** Pose on the undock path `t` seconds in (smoothstep eased, so it starts and ends at rest). True on arrival. */
export function sampleUndock(plan: UndockPlan, t: number, out: Pose): boolean {
  const arrived = t >= plan.duration;
  const u = arrived ? 1 : clamp(t / plan.duration, 0, 1);
  const s = u * u * (3 - 2 * u);
  out.x = plan.x0 + (plan.x1 - plan.x0) * s;
  out.z = plan.z0 + (plan.z1 - plan.z0) * s;
  out.heading = plan.heading;
  const length = Math.hypot(plan.x1 - plan.x0, plan.z1 - plan.z0);
  out.speed = arrived ? 0 : (-length * 6 * u * (1 - u)) / plan.duration;
  return arrived;
}
