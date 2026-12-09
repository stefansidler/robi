import { describe, expect, it } from 'vitest';
import { sdCollider } from '../../src/sim/geometry';
import { dirFromHeading } from '../../src/sim/math';
import { makeStation, makeTestLevel } from './helpers/levels';

const VACUUM_RADIUS = 0.5;

describe('test fixtures', () => {
  it('the fake dock fits a vacuum with clearance and faces its back wall, at any rotation', () => {
    for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.7]) {
      const { spec, colliders } = makeStation(3, -2, rot);
      for (const c of colliders) {
        expect(sdCollider(c, spec.park.x, spec.park.z)).toBeGreaterThan(VACUUM_RADIUS + 0.03);
      }
      const back = colliders[0]!;
      const fwd = dirFromHeading(spec.park.heading);
      const before = sdCollider(back, spec.park.x, spec.park.z);
      const after = sdCollider(back, spec.park.x + fwd.x * 0.1, spec.park.z + fwd.z * 0.1);
      expect(after).toBeLessThan(before);
    }
  });

  it('builds consistent default collect and mow levels', () => {
    const collect = makeTestLevel();
    expect(collect.objective).toBe('collect');
    expect(collect.collectibles.length).toBeGreaterThan(0);
    expect(collect.mow).toBeUndefined();
    expect(collect.colliders).toHaveLength(3);

    const mower = makeTestLevel({ robot: 'mower', obstacles: [] });
    expect(mower.objective).toBe('mow');
    expect(mower.mow?.area).toBeDefined();
    expect(mower.collectibles).toEqual([]);
  });
});
