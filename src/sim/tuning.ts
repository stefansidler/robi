/**
 * ALL gameplay numbers live here, so tuning after a playtest never means hunting through code.
 * Names are part of the contract (other modules import them); values may be tuned.
 * Units: u (1 u ~ one robot diameter), seconds, radians.
 */
import type { BatteryMode, RobotKind } from './types';

export interface RobotTuning {
  /** Collision radius (circle). */
  radius: number;
  /** Top speed in u/s. */
  maxSpeed: number;
  /** Acceleration / deceleration in u/s^2. */
  accel: number;
  decel: number;
  /** Max turn rate in rad/s. */
  turnRate: number;
}

export const TUNING = {
  /** Fixed simulation step. The view interpolates. */
  stepHz: 60,
  dt: 1 / 60,

  robot: {
    vacuum: { radius: 0.5, maxSpeed: 2.8, accel: 7, decel: 11, turnRate: 4.4 },
    mower: { radius: 0.62, maxSpeed: 3.0, accel: 5, decel: 9, turnRate: 3.4 },
  } satisfies Record<RobotKind, RobotTuning>,

  controller: {
    /** Angle error (rad) below which the robot drives at full speed; speed fades to 0 at `turnInPlaceAngle`. */
    fullSpeedAngle: 0.45,
    turnInPlaceAngle: 1.7,
    /** Intent magnitudes below this are treated as "no input". */
    deadZone: 0.05,
    /** Desired turn rate = turnGain * heading error (rad/s per rad), capped at the robot's max turn rate. */
    turnGain: 7,
    /** Time constant (s) of the turn-rate smoothing. turnGain * turnSmoothSeconds must stay <= 0.25 (no overshoot). */
    turnSmoothSeconds: 0.025,
    /** Desired acceleration = speedGain * speed error (1/s), capped by the robot's accel / decel (eased arrival and stop). */
    speedGain: 12,
  },

  collision: {
    /** Impacts slower than this (u/s into the obstacle) are silent: no bump event. */
    bumpMinSpeed: 0.35,
    /** Minimum seconds between two bump events. */
    bumpCooldown: 0.4,
    /** While pushing head-on into an obstacle the motor speed bleeds off with this time constant (s). */
    stallBleedSeconds: 0.1,
  },

  collect: {
    /** Pickup happens when item center is within robot radius + this. */
    pickupExtra: 0.1,
    /** After this many idle seconds (no pickup/mow progress) the pickup radius starts growing. */
    magnetIdleSeconds: 6,
    /** Extra pickup radius gained per further idle second, up to magnetMaxExtra. */
    magnetGrowPerSecond: 0.25,
    magnetMaxExtra: 1.6,
    /** Combo window for the rising pitch of consecutive pickups. */
    comboSeconds: 1.2,
  },

  star: {
    pickupRadius: 0.8,
  },

  mow: {
    /** Coverage mask cell size (u). */
    cell: 0.25,
    /** Coverage fraction at which mowing auto-completes. */
    finishAt: 0.95,
    /** Cutter radius around the robot center (u). Grass closer than robot radius - cutRadius to an obstacle is unreachable. */
    cutRadius: 0.55,
    /** The finish sweep that cuts the remaining grass takes this long (s). */
    sweepSeconds: 0.9,
  },

  hint: {
    /** Show a gentle hint arrow after this many seconds without progress. */
    idleSeconds: 8,
  },

  celebrate: {
    /** Seconds of confetti before the complete screen may appear. */
    seconds: 3.0,
  },

  battery: {
    /** Seconds of FULL-SPEED driving per full charge. 'off' never drains. */
    fullDriveSeconds: {
      off: Infinity,
      relaxed: 150,
      normal: 90,
      frequent: 45,
    } satisfies Record<BatteryMode, number>,
    defaultMode: 'normal' as BatteryMode,
    /** Drain per second while the motors run = (idleDrain + speedDrain * speed / maxSpeed) / fullDriveSeconds. */
    idleDrain: 0.4,
    speedDrain: 0.6,
    /** State thresholds (with hysteresis: states only improve again after `clearMargin` above the threshold). */
    lowAt: 0.3,
    veryLowAt: 0.12,
    clearMargin: 0.05,
    /** Speed multiplier while 'veryLow'. */
    veryLowSpeedScale: 0.7,
    /** Seconds between the soft low-battery "boop-boop" reminders. */
    lowReminderSeconds: 8,
    /** A station only grabs the robot below this level (or when the objective is done). */
    captureBelow: 0.8,
    /** Charge time = clamp(chargeSecondsFull * missing, chargeSecondsMin, chargeSecondsFull). */
    chargeSecondsFull: 3.5,
    chargeSecondsMin: 1.5,
  },

  station: {
    /** Auto-park capture radius around the park spot (u). */
    approachRadius: 1.8,
    /** How far the robot reverses out of the station after charging (u). */
    undockDistance: 1.5,
    /** Seconds for the straight reverse out of the station. */
    undockSeconds: 1.0,
    /** Seconds for the eased auto-park curve. */
    parkSeconds: 1.1,
    /** Seconds the robot sits at the station before undocking (after the battery is full). */
    fullPauseSeconds: 0.5,
    /** A station only captures a robot that is on its open side, give or take this much (u). */
    openSideSlack: 0.3,
  },

  rescue: {
    /** Seconds asleep at 0% before the robot starts to roll home. */
    asleepSeconds: 1.2,
    /** Rescue speed as a fraction of the robot's max speed. */
    speedScale: 0.7,
    /** Level validator requirement: rescue from any reachable point takes at most this long. */
    maxSeconds: 20,
  },

  nav: {
    /** Navigation grid cell size (u). */
    cell: 0.25,
    /** Extra clearance added to the robot radius when inflating obstacles (u). */
    margin: 0.06,
  },

  design: {
    /** Level-design rule: corridors are at least this many robot diameters wide. */
    minCorridorDiameters: 2.2,
  },
} as const;

export function robotTuning(kind: RobotKind): RobotTuning {
  return TUNING.robot[kind];
}
