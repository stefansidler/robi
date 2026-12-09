/**
 * Input-specific numbers (gameplay numbers stay in src/sim/tuning.ts).
 * Units: u = world units (about one robot diameter), px = CSS pixels, ms = milliseconds.
 */
import { TUNING } from '../sim/tuning';

export const INPUT_TUNING = {
  /** Robot collision radius used when the view does not provide one. */
  defaultRobotRadius: 0.5,

  /** Minimum time between two beeps from any source (key repeat, double events, frantic tapping). */
  beepCooldownMs: 120,

  pointer: {
    /** The robot does not drive while the finger is this close to it (x robot radius): it "arrived". */
    deadzoneRadii: 0.8,
    /** A pointerdown this close to the robot (x robot radius) pokes it (beep) instead of steering. */
    pokeRadii: 1.1,
    /** Finger distance from the robot centre (u) at which the robot drives at full speed. */
    fullSpeedDistance: 3,
    /**
     * Magnitude right outside the deadzone. It sits just above the controller's own cut-off, so the
     * robot keeps creeping up to the finger instead of stalling short of it.
     */
    creepMagnitude: TUNING.controller.deadZone * 2,
  },

  joystick: {
    /** Radius = fraction of the shorter viewport side, clamped to [minRadius, maxRadius] px. */
    radiusFraction: 0.12,
    minRadius: 60,
    maxRadius: 140,
    /** Fraction of the radius around the anchor that does not steer (finger jitter). */
    deadzone: 0.08,
  },

  gamepad: {
    /** Radial stick deadzone; the magnitude is rescaled so it starts at 0 right after it. */
    stickDeadzone: 0.2,
    /** Analog buttons (triggers) count as pressed above this value. */
    buttonThreshold: 0.5,
    /** After getGamepads() throws (blocked by a permissions policy) it is not asked again for this long. */
    retryAfterErrorMs: 5000,
  },

  touch: {
    /** A second touchend within this time of the previous one is cancelled (legacy double-tap zoom). */
    doubleTapGuardMs: 350,
  },
} as const;
