/**
 * Intent -> motion, like a real robot vacuum: it turns toward the wanted direction (rate limited and
 * smoothed, never overshooting) and only accelerates once it points roughly the right way, so a big
 * direction change becomes a turn in place.
 */
import { angleDiff, clamp, headingFromDir, smoothstep, wrapAngle } from './math';
import { TUNING } from './tuning';
import type { RobotTuning } from './tuning';
import type { Intent } from './types';

/** The motor state the controller integrates. */
export interface DriveState {
  heading: number;
  /** Signed forward speed (u/s). */
  speed: number;
  /** Signed turn rate (rad/s). */
  turnRate: number;
}

/** 1 when the robot points within fullSpeedAngle of the wanted heading, fading to 0 at turnInPlaceAngle. */
export function alignmentFactor(angleError: number): number {
  const a = Math.abs(angleError);
  const { fullSpeedAngle, turnInPlaceAngle } = TUNING.controller;
  if (a <= fullSpeedAngle) return 1;
  return 1 - smoothstep((a - fullSpeedAngle) / (turnInPlaceAngle - fullSpeedAngle));
}

/**
 * Advance the drive state by one step.
 * `speedScale` scales the top speed (the battery's very-low slowdown, the rescue roll); default 1.
 */
export function steer(
  state: DriveState,
  intent: Intent,
  rt: RobotTuning,
  speedScale = 1,
  dt: number = TUNING.dt,
): void {
  const c = TUNING.controller;
  const magnitude = clamp(intent.magnitude, 0, 1);
  const dirLen = Math.hypot(intent.dirX, intent.dirZ);
  const steering = magnitude >= c.deadZone && dirLen > 1e-9;

  let wantTurn = 0;
  let targetSpeed = 0;
  let err = 0;
  if (steering) {
    err = angleDiff(state.heading, headingFromDir(intent.dirX, intent.dirZ));
    wantTurn = clamp(err * c.turnGain, -rt.turnRate, rt.turnRate);
    targetSpeed = magnitude * rt.maxSpeed * speedScale * alignmentFactor(err);
  }

  const k = 1 - Math.exp(-dt / c.turnSmoothSeconds);
  let omega = clamp(state.turnRate, -rt.turnRate, rt.turnRate);
  omega += (wantTurn - omega) * k;
  if (!steering && Math.abs(omega) < 1e-3) omega = 0;
  let dh = omega * dt;
  if (steering && Math.abs(dh) > Math.abs(err)) {
    dh = err;
    omega = dh / dt;
  }
  state.turnRate = omega;
  state.heading = wrapAngle(state.heading + dh);

  const accel = clamp(c.speedGain * (targetSpeed - state.speed), -rt.decel, rt.accel);
  state.speed += accel * dt;
  if (targetSpeed === 0 && Math.abs(state.speed) < 0.01) state.speed = 0;
}
