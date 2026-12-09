import { describe, expect, it } from 'vitest';
import { validateLevel } from '../../src/levels/validate';
import { distToRectEdge, sdAll } from '../../src/sim/geometry';
import { TUNING } from '../../src/sim/tuning';
import { makeStation, makeTestLevel } from './helpers/levels';

describe('level validation', () => {
  it('accepts an accessible room and chooses reproducible distant and close-to-solid rescue starts', () => {
    const level = makeTestLevel();
    const report = validateLevel(level);
    expect(report.errors).toEqual([]);
    expect(report.maxStationDistance).toBeLessThan(report.reserveDistance);
    expect(report.rescueSamples).toEqual(validateLevel(level).rescueSamples);
    expect(report.rescueSamples.length).toBeGreaterThanOrEqual(4);
    expect(
      report.rescueSamples.some((p) => {
        const clearance = Math.min(
          sdAll(level.colliders, p.x, p.z),
          distToRectEdge(level.bounds, p.x, p.z),
        );
        return (
          clearance >= TUNING.robot.vacuum.radius && clearance < TUNING.robot.vacuum.radius + 0.02
        );
      }),
    ).toBe(true);
  });

  it('does not count the other side of a sealed wall as reachable just because it has a second dock', () => {
    const a = makeStation(-4.5, -2.5);
    const b = makeStation(3, -2.5, 0, 'station2');
    const level = makeTestLevel({
      stations: [a.spec, b.spec],
      obstacles: [
        ...a.colliders,
        ...b.colliders,
        { kind: 'box', x: 0, z: 0, hw: 0.2, hd: 4, rot: 0 },
      ],
      stars: [{ id: 'hidden', x: 3, z: 2 }],
    });
    const errors = validateLevel(level).errors.join('\n');
    expect(errors).toContain('station2 approach unreachable');
    expect(errors).toContain('hidden unreachable');
    expect(errors).toContain('c2 unreachable');
  });

  it('rejects overlapping items and obstructed station approaches and undock lanes', () => {
    const level = makeTestLevel({
      obstacles: [
        { kind: 'circle', x: -4.5, z: -1.15, r: 0.2 },
        { kind: 'circle', x: 4, z: 2, r: 0.2 },
      ],
    });
    const errors = validateLevel(level).errors.join('\n');
    expect(errors).toContain('station1 approach lacks clearance');
    expect(errors).toContain('parking/undock lane is obstructed');
    expect(errors).toContain('c3 overlaps');
  });

  it('detects a too-narrow passage even when a robot could physically squeeze through it', () => {
    const level = makeTestLevel({
      obstacles: [
        { kind: 'box', x: 0, z: -2.4, hw: 0.2, hd: 1.6, rot: 0 },
        { kind: 'box', x: 0, z: 2.4, hw: 0.2, hd: 1.6, rot: 0 },
      ],
    });
    expect(validateLevel(level).errors.join('\n')).toContain('narrow corridor');
  });

  it('uses distance around an obstacle, not a straight-line reserve to the dock', () => {
    const base = makeTestLevel({ bounds: { x0: -6, x1: 14, z0: -4, z1: 10 } });
    expect(validateLevel(base).errors).toEqual([]);
    const level = {
      ...base,
      colliders: [
        ...base.colliders,
        {
          kind: 'box' as const,
          x: -1,
          z: 1,
          hw: 0.25,
          hd: 5,
          rot: 0,
        },
      ],
    };
    expect(validateLevel(level).errors.join('\n')).toContain('Frequent reserve exceeded');
  });

  it('rejects a lawn mostly sealed off from the starting station', () => {
    const level = makeTestLevel({
      robot: 'mower',
      stations: [makeStation(-4.5, -2.5).spec],
      obstacles: [{ kind: 'box', x: -2, z: 0, hw: 0.25, hd: 4, rot: 0 }],
    });
    expect(validateLevel(level).errors.join('\n')).toContain('insufficient reachable lawn');
  });
});
