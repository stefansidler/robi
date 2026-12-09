import { describe, expect, it } from 'vitest';
import { angleDiff, createWorld, stationApproach, TUNING } from '../../src/sim';
import type { IWorld } from '../../src/sim';
import { makeTestLevel } from './helpers/levels';

function advance(world: IWorld, steps: number): void {
  for (let i = 0; i < steps; i++) world.step();
}

describe('fixed-step world', () => {
  it('replays identical input and events, keeping published objects and previous poses stable', () => {
    const level = makeTestLevel();
    const run = () => {
      const world = createWorld(level, { seed: 98 });
      world.debug.teleport(0, 0, 0);
      const snap = world.snapshot;
      const { robot, battery, progress, hint, collectibles, stars, station } = snap;
      const intent = { dirX: 0, dirZ: 1, magnitude: 1 };
      world.setIntent(intent);
      intent.magnitude = 0;
      advance(world, 20);
      expect(robot.z).toBeGreaterThan(0.2);
      const pose = [robot.x, robot.z, robot.heading];
      world.step();
      expect([robot.prevX, robot.prevZ, robot.prevHeading]).toEqual(pose);
      world.setIntent({ dirX: 1, dirZ: 0, magnitude: 1 });
      world.beep();
      advance(world, 40);
      world.beep();
      expect(world.snapshot).toBe(snap);
      expect(
        [robot, battery, progress, hint, collectibles, stars, station].every(
          (v, i) =>
            v ===
            [
              snap.robot,
              snap.battery,
              snap.progress,
              snap.hint,
              snap.collectibles,
              snap.stars,
              snap.station,
            ][i],
        ),
      ).toBe(true);
      expect(snap.time).toBe(61 * TUNING.dt);
      const events = world.drainEvents();
      expect(events.filter((e) => e.type === 'beep').map((e) => e.note)).toEqual([0, 1]);
      expect(world.drainEvents()).toEqual([]);
      return { snap: structuredClone(snap), events };
    };
    expect(run()).toEqual(run());
    expect(level.collectibles[0]).not.toHaveProperty('collected');
  });

  it('turns before driving, slides along a thin wall, and eases to a stop', () => {
    const w = createWorld(
      makeTestLevel({
        obstacles: [{ kind: 'box', x: 0, z: 0, hw: 0.01, hd: 3, rot: 0 }],
      }),
    );
    w.debug.teleport(-2, -2, -Math.PI / 2);
    const r = w.snapshot.robot;
    w.setIntent({ dirX: 1, dirZ: 0.6, magnitude: 1 });
    w.step();
    expect(r.speed).toBe(0);
    expect(Math.abs(angleDiff(r.prevHeading, r.heading))).toBeLessThanOrEqual(
      TUNING.robot.vacuum.turnRate * TUNING.dt,
    );
    for (let i = 0; i < 145; i++) {
      w.step();
      expect(r.x).toBeLessThanOrEqual(-r.radius - 0.01 + 1e-8);
    }
    expect(r.z).toBeGreaterThan(-0.2);
    expect(w.drainEvents().filter((e) => e.type === 'bump')).toHaveLength(1);
    w.setIntent({ dirX: 0, dirZ: 0, magnitude: 0 });
    w.step();
    expect(r.speed).toBeGreaterThan(0);
    advance(w, 60);
    expect(r.speed).toBe(0);
  });

  it('hints after no progress, pulls in nearby crumbs, then docks to finish without requiring stars', () => {
    const level = makeTestLevel({
      collectibles: [
        { id: 'a', kind: 'cereal', x: 1.4, z: 0 },
        { id: 'b', kind: 'crumb', x: -1.4, z: 0 },
      ],
      stars: [{ id: 'bonus', x: 4, z: 3 }],
    });
    const w = createWorld(level, { batteryMode: 'off' });
    w.debug.teleport(0, 0);
    advance(w, 8 * 60);
    expect(w.snapshot.hint).toEqual({ kind: 'collect', target: { x: 1.4, z: 0 } });
    advance(w, 2 * 60);
    expect(w.snapshot.phase).toBe('goHome');
    expect(w.snapshot.hint.kind).toBe('home');
    expect(w.snapshot.station?.armed).toBe(true);
    const events = w.drainEvents();
    expect(events.filter((e) => e.type === 'pickup').map((e) => e.combo)).toEqual([1, 2]);
    expect(events.filter((e) => e.type === 'objectiveDone')).toHaveLength(1);
    const station = level.stations[0];
    const p = stationApproach(station);
    w.debug.teleport(p.x, p.z, 1);
    w.step();
    expect(w.snapshot.phase).toBe('parking');
    advance(w, 160);
    expect(w.snapshot.phase).toBe('celebrate');
    expect(w.snapshot.robot).toMatchObject(station.park);
    expect(w.snapshot.progress.stars).toBe(0);
    expect(w.drainEvents().map((e) => e.type)).toEqual(['parkStart', 'docked']);
  });

  it('stamps a continuous cut, excludes a bed and sweeps the final few percent without more driving', () => {
    const w = createWorld(
      makeTestLevel({
        robot: 'mower',
        mow: {
          area: { x0: -2, x1: 2, z0: -0.5, z1: 0.5 },
          exclude: [{ kind: 'circle', x: 0, z: 0, r: 0.3 }],
        },
      }),
    );
    w.debug.teleport(-2.2, 0, Math.PI / 2);
    w.setIntent({ dirX: 1, dirZ: 0, magnitude: 1 });
    const mask = w.snapshot.mow!;
    for (let i = 0; i < 180 && !w.snapshot.progress.objectiveDone; i++) w.step();
    expect(w.snapshot.phase).toBe('goHome');
    expect(w.snapshot.progress.coverage).toBeGreaterThanOrEqual(0.95);
    expect(w.snapshot.progress.coverage).toBeLessThan(1);
    w.setIntent({ dirX: 0, dirZ: 0, magnitude: 0 });
    advance(w, 60);
    expect(w.snapshot.mow).toBe(mask);
    expect(w.snapshot.progress.coverage).toBe(1);
    expect(mask.mowable).toContain(0);
    expect(mask.data.every((byte, i) => byte === 255 * mask.mowable[i])).toBe(true);
    const total = w.drainEvents().reduce((n, e) => n + (e.type === 'mow' ? e.cells : 0), 0);
    expect(total).toBe(mask.mowable.reduce((a, b) => a + b, 0));
  });
});
