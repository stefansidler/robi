/**
 * SHARED SIMULATION CONTRACTS (pure TypeScript: no DOM, no three.js imports in src/sim).
 *
 * COORDINATES - identical to three.js world space, so the view never has to convert:
 *   x = right (screen right), z = toward the camera (screen down), y = up (the sim never uses y).
 *   1 unit (u) is about one robot-vacuum diameter.
 *
 * ANGLES - `heading` and `rot` are radians about +Y, exactly like three.js `Object3D.rotation.y`:
 *   forward for angle a is (sin a, cos a) in (x, z). Models face +Z at angle 0.
 *   local +X maps to world (cos a, -sin a); local +Z maps to world (sin a, cos a).
 *   Use the helpers in ./math.ts (dirFromHeading, rotLocalToWorld, ...) instead of re-deriving.
 *
 * OWNERSHIP - this file is owned by the sim-core agent. Everyone else treats it as read-only.
 * Additions are fine (new optional fields, new union members); never rename or remove things.
 */

/** A point or direction on the ground plane. */
export interface V2 {
  x: number;
  z: number;
}

/** Axis-aligned rectangle on the ground plane (x0 < x1, z0 < z1). */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface CircleCollider {
  kind: 'circle';
  x: number;
  z: number;
  r: number;
}

/**
 * Oriented box. (x, z) is the center, hw/hd are the half extents along the box's own local X / Z
 * axes, `rot` rotates the box about +Y (three.js rotation.y convention).
 */
export interface BoxCollider {
  kind: 'box';
  x: number;
  z: number;
  hw: number;
  hd: number;
  rot: number;
}

/** A static obstacle. In SimLevel these are in WORLD space; in the asset manifest they are in MODEL space. */
export type Collider = CircleCollider | BoxCollider;

export type RobotKind = 'vacuum' | 'mower';

/** How fast the battery drains. 'off' never drains. See TUNING.battery.fullDriveSeconds. */
export type BatteryMode = 'off' | 'relaxed' | 'normal' | 'frequent';

export type BatteryState = 'good' | 'low' | 'veryLow' | 'empty';

/**
 * What the player (or the bot / path follower) wants to do this step.
 * (dirX, dirZ) is a unit vector in world XZ (or 0,0 for "no steering"); magnitude 0..1 is how hard
 * to drive (0 = stop). The controller turns toward the direction and only accelerates when roughly aligned.
 */
export interface Intent {
  dirX: number;
  dirZ: number;
  magnitude: number;
}

export type CollectibleKind = 'crumb' | 'dustbunny' | 'cereal';

/** An item the vacuum sucks up (objective = collect all). */
export interface CollectibleDef {
  id: string;
  kind: CollectibleKind;
  x: number;
  z: number;
  /** View-only model variant (e.g. which crumb shape). */
  variant?: number;
}

/** Optional hidden gold star (reward only, never needed to finish a level). */
export interface StarDef {
  id: string;
  x: number;
  z: number;
}

/**
 * A charging station (vacuum dock / mower garage). It is also where the level ends.
 * The robot parks nose-first onto `park`, facing `park.heading` (toward the back wall of the station).
 * The open side of the station is BEHIND the parked robot. Walls of the station are part of SimLevel.colliders.
 */
export interface StationSpec {
  id: string;
  /** Asset id of the station model, e.g. 'station_vacuum' or 'station_mower'. */
  model: string;
  /** Placement of the model in world space. */
  x: number;
  z: number;
  rot: number;
  /** Where the robot parks (world space) and which way it faces when parked. */
  park: { x: number; z: number; heading: number };
}

export interface MowDef {
  /** Lawn rectangle covered by the coverage mask (world space). */
  area: Rect;
  /** Mask cell size in u. Default TUNING.mow.cell. */
  cell?: number;
  /** Extra non-mowable shapes (flower beds, pond, paths) in addition to SimLevel.colliders. */
  exclude?: Collider[];
  /** Coverage 0..1 at which the objective completes automatically. Default TUNING.mow.finishAt. */
  finishAt?: number;
}

/** Everything the headless simulation needs to know about a level (world space, fully resolved). */
export interface SimLevel {
  id: string;
  robot: RobotKind;
  /** Outer play area. The robot can never leave it. Walls inside/around it are colliders. */
  bounds: Rect;
  /** All static obstacles in world space: walls, props, station walls. */
  colliders: Collider[];
  /** At least one. The robot starts parked on stations[0] and backs out on its first steering input. */
  stations: StationSpec[];
  /** Start battery 0..1 (default 1). Level 1 of each robot uses about 0.55. */
  batteryStart?: number;
  objective: 'collect' | 'mow';
  /** Items for the 'collect' objective. */
  collectibles: CollectibleDef[];
  /** Required for the 'mow' objective. */
  mow?: MowDef;
  /** Up to 3 optional gold stars. */
  stars: StarDef[];
}

/**
 * driving    - player controls the robot.
 * parking    - eased auto-park onto a station (recharge, or the final dock).
 * charging   - parked, battery filling.
 * undocking  - backing out of the station; control returns afterwards.
 * rescue     - battery was 0: robot ignores input, sleeps, then rolls itself home (see rescueStage).
 * goHome     - objective done: player drives to the station (it glows, an arrow guides).
 * celebrate  - docked after the objective: confetti, stars, then the complete screen.
 */
export type Phase =
  'driving' | 'parking' | 'charging' | 'undocking' | 'rescue' | 'goHome' | 'celebrate';

export type RescueStage = 'asleep' | 'rolling';

/** The five discrete steps of the HUD battery icon, derived from level. */
export const BATTERY_SEGMENTS = 5;

/** Lit HUD segments for a battery level: ceil(level * BATTERY_SEGMENTS), 0 only when the level is 0. */
export function batterySegments(level: number): number {
  if (!(level > 0)) return 0;
  return Math.max(1, Math.min(BATTERY_SEGMENTS, Math.ceil(level * BATTERY_SEGMENTS - 1e-9)));
}

export interface RobotState {
  x: number;
  z: number;
  heading: number;
  /** Pose at the previous fixed step, for render interpolation. */
  prevX: number;
  prevZ: number;
  prevHeading: number;
  /** Signed forward speed in u/s (negative while reversing, e.g. undocking). */
  speed: number;
  /** Signed turn rate in rad/s. */
  turnRate: number;
  radius: number;
}

export interface BatteryStatus {
  /** 0..1 */
  level: number;
  state: BatteryState;
  mode: BatteryMode;
  charging: boolean;
  /** Lit HUD segments 0..BATTERY_SEGMENTS (ceil(level * 5), 0 only when empty). */
  segments: number;
}

export type HintKind = 'none' | 'collect' | 'mow' | 'station' | 'home';

export interface HintState {
  kind: HintKind;
  /** World-space target the hint arrow should point to, or null. */
  target: V2 | null;
}

export interface StationInfo {
  id: string;
  x: number;
  z: number;
  /** Straight-line distance robot -> park spot. */
  distance: number;
  /**
   * World heading (radians, same convention as robot heading) the ground arrow should point,
   * following the nav path around walls (not just the straight line).
   */
  arrow: number;
  /** True while the station would grab the robot (battery < capture level, or objective done, and re-armed). */
  armed: boolean;
}

export interface CollectibleState extends CollectibleDef {
  collected: boolean;
}

export interface StarState extends StarDef {
  collected: boolean;
}

/** Coverage mask for the mower. Updated in place; `version` increments whenever `data` changes. */
export interface MowMask {
  cols: number;
  rows: number;
  cell: number;
  /** World position of the mask's (0,0) corner (= area.x0, area.z0). */
  x0: number;
  z0: number;
  /** One byte per cell, row-major (index = row * cols + col, row grows with +z): 255 = mown, 0 = not yet. */
  data: Uint8Array;
  /** 1 where the cell is mowable grass, 0 where it is excluded (beds, pond, obstacles). */
  mowable: Uint8Array;
  version: number;
}

export interface Progress {
  collected: number;
  total: number;
  /** Mow coverage 0..1 over mowable cells (0 for collect levels). */
  coverage: number;
  objectiveDone: boolean;
  stars: number;
  starsTotal: number;
}

/** Read-only view of the world. The World mutates it in place each step: copy what you need to keep. */
export interface WorldSnapshot {
  /** Simulated seconds since the level started. */
  time: number;
  phase: Phase;
  /** Seconds since the current phase started. */
  phaseTime: number;
  rescueStage: RescueStage | null;
  robot: RobotState;
  battery: BatteryStatus;
  /** The nearest station by path distance (null only if the level has none). */
  station: StationInfo | null;
  hint: HintState;
  progress: Progress;
  collectibles: ReadonlyArray<CollectibleState>;
  stars: ReadonlyArray<StarState>;
  mow: MowMask | null;
}

/** Events drive audio, particles and robot emotions. They are emitted during step() and drained by the caller. */
export type SimEvent =
  | { type: 'pickup'; id: string; kind: CollectibleKind; x: number; z: number; combo: number }
  | { type: 'star'; id: string; x: number; z: number; total: number }
  | { type: 'bump'; x: number; z: number; /** 0..1 */ strength: number }
  | { type: 'beep'; /** index into the pentatonic cycle, 0.. */ note: number }
  | { type: 'mow'; /** cells newly cut this step (>0) */ cells: number; x: number; z: number }
  | { type: 'objectiveDone' }
  | {
      type: 'batteryLow';
      /** Repeat the sound, not the first-warning tutorial bubble. */
      reminder?: true;
    }
  | { type: 'batteryVeryLow' }
  | { type: 'batteryEmpty' }
  | { type: 'rescueStart' }
  | { type: 'rescueRolling' }
  | { type: 'parkStart'; stationId: string }
  | { type: 'chargeStart'; stationId: string }
  | { type: 'chargeTick'; level: number; /** newly lit HUD segment 1..5 */ segment: number }
  | { type: 'chargeFull' }
  | { type: 'undockStart' }
  | { type: 'docked'; stationId: string };

export interface WorldOptions {
  /** Default 'normal'. */
  batteryMode?: BatteryMode;
  /** Seed for any randomness (default fixed). The sim must be deterministic for a given seed + input sequence. */
  seed?: number;
}

/** The facade the view, input, audio, validator, bot and tests all use. Implemented by `World` in ./world.ts. */
export interface IWorld {
  readonly level: SimLevel;
  readonly snapshot: WorldSnapshot;
  /** Latest steering intent; stays in effect until replaced. Ignored while the robot is auto-driving (parking, charging, rescue, celebrate). */
  setIntent(intent: Intent): void;
  /** Play the next pentatonic note (flash LED/eyes). Emits a 'beep' event. */
  beep(): void;
  /** Advance exactly TUNING.dt seconds. */
  step(): void;
  /** Return and clear the events emitted since the last drain. */
  drainEvents(): SimEvent[];
  /** Turning the battery off restores a full battery and immediately ends an in-flight rescue. */
  setBatteryMode(mode: BatteryMode): void;
  /** Test/debug hooks (used by unit tests, the bot and the E2E debug hook). Not for gameplay code. */
  debug: {
    setBattery(level: number): void;
    /** Place at a collision-resolved pose without sweeping the intervening area or erasing progress. */
    teleport(x: number, z: number, heading?: number): void;
  };
}
