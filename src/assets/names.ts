/**
 * Names shared between the Blender scripts (assets/conventions.json) and the renderer.
 *
 * Pivot / axis conventions for animated parts (authored in Blender, honoured by the view):
 *   Brush_L/R, Turret  - spin about the node's local +Y (up). Origin at the part's rotation center.
 *   Wheel_*            - spin about the node's local +X (axle along X). Origin at the axle center.
 *   Lid_L/R            - eyelid cap authored in the OPEN (retracted) pose at rotation (0,0,0). The custom
 *                        property `closedRotX` (radians, about local X) fully closes it:
 *                        view sets lid.rotation.x = closedRotX * closeAmount (0 open .. 1 closed).
 *   Pupil_L/R          - small dark discs on the eyes; the view nudges them in local X/Z to "look".
 *                        Optional custom property `lookRange` (u) = max nudge, default 0.02.
 *   Led                - mesh with its own unique material `LedMat`; the view drives its emissive color.
 *   Beacon             - emissive ring on a station with its own material `BeaconMat`; the view pulses it.
 *   ParkSpot           - empty on a station: position = where the robot parks, rotation = facing when parked.
 *                        Exported into the manifest (AssetInfo.park), not used at runtime as a node.
 *   BodyPaint          - the body material (shared by all painted parts); the view tints its color.
 * Blender custom properties on objects reach three.js as node.userData (glTF extras).
 */
import type { CollectibleKind } from '../sim/types';

export const NODE = {
  body: 'Body',
  eyeL: 'Eye_L',
  eyeR: 'Eye_R',
  pupilL: 'Pupil_L',
  pupilR: 'Pupil_R',
  lidL: 'Lid_L',
  lidR: 'Lid_R',
  brushL: 'Brush_L',
  brushR: 'Brush_R',
  turret: 'Turret',
  led: 'Led',
  wheelFL: 'Wheel_FL',
  wheelFR: 'Wheel_FR',
  wheelRL: 'Wheel_RL',
  wheelRR: 'Wheel_RR',
  beacon: 'Beacon',
  contacts: 'Contacts',
  parkSpot: 'ParkSpot',
} as const;

export const MATERIAL = {
  bodyPaint: 'BodyPaint',
  led: 'LedMat',
  beacon: 'BeaconMat',
} as const;

export const EXTRAS = {
  lidClosedRotX: 'closedRotX',
  pupilLookRange: 'lookRange',
} as const;

export const ASSET = {
  robotVacuum: 'robot_vacuum',
  robotMower: 'robot_mower',
  stationVacuum: 'station_vacuum',
  stationMower: 'station_mower',
  star: 'collect_star',
  bolt: 'collect_bolt',
} as const;

const CRUMB_VARIANTS = ['collect_crumb_a', 'collect_crumb_b', 'collect_crumb_c'] as const;

/** Asset id for a collectible kind (+ optional variant for crumbs). */
export function collectibleAssetId(kind: CollectibleKind, variant = 0): string {
  switch (kind) {
    case 'crumb':
      return CRUMB_VARIANTS[Math.abs(Math.trunc(variant)) % CRUMB_VARIANTS.length]!;
    case 'dustbunny':
      return 'collect_dustbunny';
    case 'cereal':
      return 'collect_cereal';
  }
}
