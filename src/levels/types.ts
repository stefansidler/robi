/**
 * Level description contracts.
 *
 * Authors write a `LevelSpec` (props, walls, stations by model id and placement; colliders are NOT hand-written)
 * and call `buildLevel(spec)` (./build.ts), which resolves colliders and station park spots from the asset
 * manifest so collisions always match the visible models. The result is a `LevelDef`:
 *   - `sim`   : the fully resolved world-space data for the headless simulation (SimLevel)
 *   - `scene` : visuals (floors, walls, props, camera) for the renderer
 *
 * The default overhead camera looks toward -z (screen-up = world -z, screen-right = world +x), so the
 * "front" of a dollhouse room is its +z side and the back wall is at -z.
 */
import type { CollectibleDef, MowDef, Rect, RobotKind, SimLevel, StarDef } from '../sim/types';

export type Theme = 'indoor' | 'garden';

/** Procedural floor/ground texture kinds the renderer knows how to paint. */
export type FloorKind = 'wood' | 'tile' | 'carpet' | 'grass' | 'path' | 'sand';

export interface FloorPatch {
  surface: FloorKind;
  /** Exactly one of `rect` / `circle`. Patches are drawn in array order (later on top). */
  rect?: Rect;
  circle?: { x: number; z: number; r: number };
  /** Optional CSS color multiplied into the texture. */
  tint?: string;
}

/** A wall-like box. Always an obstacle: buildLevel adds it to the sim colliders. */
export interface WallSegment {
  /** Center. */
  x: number;
  z: number;
  /** Half extents along the segment's local X / Z axes. */
  hw: number;
  hd: number;
  rot?: number;
  /** Visual height in u. Dollhouse rule: front (+z) wall and interior partitions stay low (~0.5-0.8) so nothing hides the robot. */
  height: number;
  style: 'wall' | 'partition' | 'hedge' | 'fence';
  /** Optional CSS color. */
  color?: string;
}

export interface PropPlacement {
  /** Asset id from the manifest (e.g. 'sofa'). */
  asset: string;
  x: number;
  z: number;
  /** Radians about +Y (default 0). */
  rot?: number;
  scale?: number;
  /** false = decor only: no collider even if the manifest defines one. Default true. */
  collide?: boolean;
  /** true = a loose toy that the robot can push and tumble. */
  movable?: boolean;
}

export interface CameraDef {
  /** 'fit' zooms to show the whole level; 'follow' tracks the robot and clamps to the level bounds. */
  mode: 'fit' | 'follow';
  /** Pitch above the horizon in degrees (default 58). */
  pitchDeg?: number;
  /** Vertical field of view in degrees (default 35). */
  fov?: number;
  /** Extra margin around the bounds for 'fit' (u, default 1). */
  padding?: number;
  /** For 'follow': how many u are visible across the shorter screen side (default 14). */
  followSpan?: number;
}

export interface SceneDef {
  theme: Theme;
  /** CSS color behind/around the level (sky or room backdrop). */
  background: string;
  floors: FloorPatch[];
  walls: WallSegment[];
  props: PropPlacement[];
  camera: CameraDef;
}

export interface StationPlacement {
  /** Defaults to 'station1', 'station2', ... */
  id?: string;
  /** Station asset id: 'station_vacuum' or 'station_mower'. */
  model: string;
  x: number;
  z: number;
  rot?: number;
}

/** What a level author writes. */
export interface LevelSpec {
  /** Unique, kebab-case, e.g. 'living-room'. */
  id: string;
  robot: RobotKind;
  /** 1-based position within the robot's levels. */
  number: number;
  /** Basename (no extension) of the level-select thumbnail in public/thumbs. Defaults to the level id. */
  thumb?: string;
  /** Outer play area (the robot cannot leave it). */
  bounds: Rect;
  scene: SceneDef;
  /** At least one; the robot starts parked on the first. */
  stations: StationPlacement[];
  /** 0..1, default 1. Level 1 of each robot uses about 0.55. */
  batteryStart?: number;
  /** Vacuum levels. */
  collectibles?: CollectibleDef[];
  /** Mower levels (required for robot 'mower'). */
  mow?: MowDef;
  /** Up to 3 hidden gold stars. */
  stars?: StarDef[];
}

/** A fully resolved level. */
export interface LevelDef {
  id: string;
  robot: RobotKind;
  number: number;
  thumb: string;
  sim: SimLevel;
  scene: SceneDef;
}
