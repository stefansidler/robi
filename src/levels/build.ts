import { manifest as realManifest, type Manifest } from '../assets/manifest';
import { transformCollider, transformPoint } from '../sim/math';
import type { Collider, SimLevel, StationSpec } from '../sim/types';
import type { LevelDef, LevelSpec } from './types';

/**
 * Resolve a LevelSpec into a LevelDef: derive world-space colliders (walls, props, station walls) and the
 * stations' park spots from the asset manifest. `mf` is injectable for tests.
 */
export function buildLevel(spec: LevelSpec, mf: Manifest = realManifest): LevelDef {
  if (spec.stations.length < 1) {
    throw new Error(`Level "${spec.id}" needs at least one station`);
  }
  if (spec.robot === 'mower' && !spec.mow) {
    throw new Error(`Level "${spec.id}" is a mower level and needs a \`mow\` area`);
  }

  const colliders: Collider[] = [];

  for (const w of spec.scene.walls) {
    colliders.push({ kind: 'box', x: w.x, z: w.z, hw: w.hw, hd: w.hd, rot: w.rot ?? 0 });
  }

  for (const p of spec.scene.props) {
    const info = mf.assets[p.asset];
    if (!info) throw new Error(`Level "${spec.id}": unknown prop asset "${p.asset}"`);
    if (p.collide === false || p.movable) continue;
    const place = { x: p.x, z: p.z, rot: p.rot ?? 0, scale: p.scale };
    for (const c of info.colliders) colliders.push(transformCollider(c, place));
  }

  const stations: StationSpec[] = spec.stations.map((s, i) => {
    const info = mf.assets[s.model];
    if (!info) throw new Error(`Level "${spec.id}": unknown station asset "${s.model}"`);
    if (!info.park)
      throw new Error(`Level "${spec.id}": station asset "${s.model}" has no ParkSpot`);
    const place = { x: s.x, z: s.z, rot: s.rot ?? 0 };
    const park = transformPoint(info.park.x, info.park.z, place);
    for (const c of info.colliders) colliders.push(transformCollider(c, place));
    return {
      id: s.id ?? `station${i + 1}`,
      model: s.model,
      x: place.x,
      z: place.z,
      rot: place.rot,
      park: { x: park.x, z: park.z, heading: place.rot + info.park.heading },
    };
  });

  const sim: SimLevel = {
    id: spec.id,
    robot: spec.robot,
    bounds: { ...spec.bounds },
    colliders,
    stations,
    batteryStart: spec.batteryStart,
    objective: spec.robot === 'vacuum' ? 'collect' : 'mow',
    collectibles: spec.collectibles ?? [],
    mow: spec.mow,
    stars: spec.stars ?? [],
  };

  return {
    id: spec.id,
    robot: spec.robot,
    number: spec.number,
    thumb: spec.thumb ?? spec.id,
    sim,
    scene: spec.scene,
  };
}
