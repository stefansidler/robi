import { transformCollider, transformPoint } from '../../../src/sim/math';
import type { Collider, Rect, RobotKind, SimLevel, StationSpec } from '../../../src/sim/types';

/**
 * Shared fixtures for simulation / navigation / validator tests. Read-only for everyone except the
 * orchestrator: if you need something different, build it locally in your own test file.
 */

/**
 * Model-space walls of the fake dock. Same convention as the real station models: the open side faces +Z,
 * the back wall is at -Z, the pad is drive-over (no collider) and the robot parks at (0, -0.15) facing
 * the back wall (heading PI). The interior is 1.5 u wide and the park spot sits 0.55 u in front of the back wall.
 */
const DOCK_WALLS: readonly Collider[] = [
  { kind: 'box', x: 0, z: -0.85, hw: 0.95, hd: 0.15, rot: 0 },
  { kind: 'box', x: -0.85, z: -0.1, hw: 0.1, hd: 0.6, rot: 0 },
  { kind: 'box', x: 0.85, z: -0.1, hw: 0.1, hd: 0.6, rot: 0 },
];
const DOCK_PARK = { x: 0, z: -0.15, heading: Math.PI };

export interface TestStation {
  spec: StationSpec;
  /** World-space wall colliders; add them to SimLevel.colliders. */
  colliders: Collider[];
}

/** A dock placed at (x, z) and rotated by `rot` (rotation.y convention: rot = PI/2 opens toward +X). */
export function makeStation(x: number, z: number, rot = 0, id = 'station1'): TestStation {
  const place = { x, z, rot };
  const park = transformPoint(DOCK_PARK.x, DOCK_PARK.z, place);
  return {
    spec: {
      id,
      model: 'station_vacuum',
      x,
      z,
      rot,
      park: { x: park.x, z: park.z, heading: rot + DOCK_PARK.heading },
    },
    colliders: DOCK_WALLS.map((c) => transformCollider(c, place)),
  };
}

const DEFAULT_LAWN: Rect = { x0: -5.5, z0: -3.5, x1: 5.5, z1: 3.5 };

export type TestLevelOverrides = Partial<Omit<SimLevel, 'colliders'>> & {
  /** Extra world-space obstacles (props, inner walls). */
  obstacles?: Collider[];
};

/**
 * An open 12 x 8 room (x -6..6, z -4..4) with one fake dock at the back-left (-4.5, -2.5) opening toward +Z,
 * three collectibles (collect objective) or a lawn (mower / mow objective) and no stars.
 * The robot starts parked at (-4.5, -2.65) facing the back wall. Any SimLevel field can be overridden;
 * `colliders` is the dock's walls plus `obstacles`. When you override `stations`, pass the matching
 * station walls (see makeStation) through `obstacles`.
 */
export function makeTestLevel(over: TestLevelOverrides = {}): SimLevel {
  const { obstacles = [], ...rest } = over;
  const robot: RobotKind = rest.robot ?? 'vacuum';
  const objective = rest.objective ?? (robot === 'mower' ? 'mow' : 'collect');
  const dock = makeStation(-4.5, -2.5, 0);
  const stations = rest.stations ?? [dock.spec];
  const dockWalls = rest.stations ? [] : dock.colliders;
  const collectibles =
    rest.collectibles ??
    (objective === 'collect'
      ? [
          { id: 'c1', kind: 'crumb' as const, x: -1, z: 1 },
          { id: 'c2', kind: 'crumb' as const, x: 2, z: -1 },
          { id: 'c3', kind: 'dustbunny' as const, x: 4, z: 2 },
        ]
      : []);
  const mow = rest.mow ?? (objective === 'mow' ? { area: { ...DEFAULT_LAWN } } : undefined);

  return {
    id: 'test',
    bounds: { x0: -6, z0: -4, x1: 6, z1: 4 },
    stars: [],
    ...rest,
    robot,
    objective,
    stations,
    collectibles,
    mow,
    colliders: [...dockWalls, ...obstacles],
  };
}
