import { describe, expect, it } from 'vitest';
import type { Manifest } from '../../src/assets/manifest';
import { buildLevel } from '../../src/levels/build';
import type { LevelSpec } from '../../src/levels/types';

const mf: Manifest = {
  version: 1,
  assets: {
    sofa: {
      id: 'sofa',
      file: 'models/sofa.glb',
      category: 'indoor',
      tris: 900,
      bytes: 1000,
      bbox: { min: [-1, 0, -0.5], max: [1, 0.8, 0.5] },
      colliders: [{ kind: 'box', x: 0, z: 0, hw: 1, hd: 0.5, rot: 0 }],
    },
    rug: {
      id: 'rug',
      file: 'models/rug.glb',
      category: 'indoor',
      tris: 12,
      bytes: 100,
      bbox: { min: [-1, 0, -1], max: [1, 0.02, 1] },
      colliders: [],
    },
    station_vacuum: {
      id: 'station_vacuum',
      file: 'models/station_vacuum.glb',
      category: 'station',
      tris: 800,
      bytes: 1000,
      bbox: { min: [-0.8, 0, -1], max: [0.8, 1, 0.6] },
      colliders: [{ kind: 'box', x: 0, z: -0.8, hw: 0.7, hd: 0.2, rot: 0 }],
      park: { x: 0, z: -0.2, heading: Math.PI },
    },
  },
};

function spec(overrides: Partial<LevelSpec> = {}): LevelSpec {
  return {
    id: 't',
    robot: 'vacuum',
    number: 1,
    bounds: { x0: -5, z0: -5, x1: 5, z1: 5 },
    scene: {
      theme: 'indoor',
      background: '#fff',
      floors: [{ surface: 'wood', rect: { x0: -5, z0: -5, x1: 5, z1: 5 } }],
      walls: [{ x: 0, z: -5, hw: 5, hd: 0.2, height: 2, style: 'wall' }],
      props: [
        { asset: 'sofa', x: 2, z: 1, rot: Math.PI / 2 },
        { asset: 'rug', x: 0, z: 0 },
        { asset: 'sofa', x: -2, z: 1, collide: false },
      ],
      camera: { mode: 'fit' },
    },
    stations: [{ model: 'station_vacuum', x: 3, z: 3, rot: Math.PI / 2 }],
    ...overrides,
  };
}

describe('buildLevel', () => {
  it('derives colliders from walls, props and stations using the manifest', () => {
    const lvl = buildLevel(spec(), mf);
    // wall + one sofa (second sofa is decor, rug is drive-over) + one station wall
    expect(lvl.sim.colliders).toHaveLength(3);
    const sofa = lvl.sim.colliders[1];
    expect(sofa?.kind).toBe('box');
    if (sofa?.kind === 'box') {
      expect(sofa.x).toBeCloseTo(2);
      expect(sofa.z).toBeCloseTo(1);
      expect(sofa.rot).toBeCloseTo(Math.PI / 2);
    }
  });

  it('leaves movable props out of the static collision geometry', () => {
    const level = spec();
    level.scene.props.push({ asset: 'sofa', x: 1, z: 2, movable: true });
    const built = buildLevel(level, mf);
    expect(built.sim.colliders).toHaveLength(3);
    expect(built.scene.props.at(-1)?.movable).toBe(true);
  });

  it('computes the station park spot and heading in world space', () => {
    const lvl = buildLevel(spec(), mf);
    const st = lvl.sim.stations[0]!;
    expect(st.id).toBe('station1');
    // model-space park (0, -0.2) on a model rotated +90deg: local -Z maps to world -X
    expect(st.park.x).toBeCloseTo(3 - 0.2);
    expect(st.park.z).toBeCloseTo(3);
    expect(st.park.heading).toBeCloseTo(Math.PI / 2 + Math.PI);
  });

  it('picks the objective from the robot and defaults thumb/stars', () => {
    const lvl = buildLevel(spec(), mf);
    expect(lvl.sim.objective).toBe('collect');
    expect(lvl.thumb).toBe('t');
    expect(lvl.sim.stars).toEqual([]);
  });

  it('fails loudly on unknown assets, missing stations and mowers without a lawn', () => {
    const bad = spec();
    bad.scene.props = [{ asset: 'nope', x: 0, z: 0 }];
    expect(() => buildLevel(bad, mf)).toThrow(/unknown prop asset/);
    expect(() => buildLevel(spec({ stations: [] }), mf)).toThrow(/at least one station/);
    expect(() => buildLevel(spec({ robot: 'mower' }), mf)).toThrow(/needs a `mow` area/);
  });
});
