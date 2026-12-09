import { describe, expect, it } from 'vitest';
import {
  PathFollower,
  TUNING,
  buildNavGrid,
  createWorld,
  findPath,
  followRadius,
  lineOfSight,
  pathLength,
  sdAll,
  stationApproach,
} from '../../src/sim';
import type { Collider, RobotKind, SimEvent } from '../../src/sim';
import { makeStation, makeTestLevel } from './helpers/levels';

// Spans down from the back wall. Both driver and rescue must go round its +Z end.
const wall: Collider = { kind: 'box', x: 0, z: -1.5, hw: 0.16, hd: 2.5, rot: 0 };

describe('navigation with real motors and collisions', () => {
  it('finishes an acute dock lead-in after rounding its corner short of the end plane', () => {
    const w = createWorld(makeTestLevel(), { batteryMode: 'off' });
    const r = w.snapshot.robot;
    w.debug.teleport(-0.125, -3.375, 2.04);
    const points = [r, { x: -0.125, z: -3.125 }, { x: -4.5, z: 0.05 }, { x: -4.5, z: -1.15 }];
    const f = new PathFollower(points, { speedRatio: TUNING.rescue.speedScale });
    for (let i = 0; i < 500 && !f.done; i++) {
      w.setIntent(f.update(r.x, r.z, r.heading, r.speed));
      w.step();
    }
    expect(f.done).toBe(true);
    expect(Math.hypot(r.x + 4.5, r.z + 1.15)).toBeLessThan(0.13);
  });

  it('rolls out of a physically reachable room disconnected by the usual navigation margin', () => {
    // At +Z the clearance is 1.12: the 1.0-diameter vacuum fits but the comfort grid does not.
    const divider: Collider = { kind: 'box', x: 1, z: -0.56, hw: 0.16, hd: 3.44, rot: 0 };
    const level = makeTestLevel({ obstacles: [divider] });
    const w = createWorld(level);
    const { robot: r } = w.snapshot;
    w.debug.teleport(3, -2.5, Math.PI);
    expect(
      findPath(buildNavGrid(level, followRadius(r.radius)), r, stationApproach(level.stations[0])),
    ).toBeNull();
    w.debug.setBattery(0);
    let highZ = r.z;
    for (let i = 0; i < TUNING.rescue.maxSeconds * 60 && w.snapshot.phase !== 'charging'; i++) {
      w.step();
      highZ = Math.max(highZ, r.z);
      expect(Math.hypot(r.x - r.prevX, r.z - r.prevZ)).toBeLessThan(0.08);
    }
    expect(w.snapshot.phase).toBe('charging');
    expect(highZ).toBeGreaterThanOrEqual(2.88 + r.radius);
  });

  it.each<RobotKind>(['vacuum', 'mower'])(
    '%s follows an A* detour to its goal without clipping a corner',
    (robot) => {
      const level = makeTestLevel({ robot, obstacles: [wall] });
      const w = createWorld(level, { batteryMode: 'off' });
      const r = w.snapshot.robot;
      const grid = buildNavGrid(level, followRadius(r.radius));
      const from = { x: 2, z: -2 };
      const to = { x: -2, z: -2 };
      const path = findPath(grid, from, to)!;
      expect(pathLength(path)).toBeGreaterThan(7);
      for (let i = 1; i < path.length; i++) {
        expect(lineOfSight(grid, path[i - 1].x, path[i - 1].z, path[i].x, path[i].z)).toBe(true);
      }
      const follower = new PathFollower(path, { robot });
      w.debug.teleport(from.x, from.z, Math.PI);
      let highZ = r.z;
      for (let i = 0; i < 800 && !follower.done; i++) {
        w.setIntent(follower.update(r.x, r.z, r.heading, r.speed));
        w.step();
        highZ = Math.max(highZ, r.z);
      }
      expect(follower.done).toBe(true);
      expect(highZ).toBeGreaterThan(1 + r.radius);
      expect(Math.hypot(r.x - to.x, r.z - to.z)).toBeLessThan(0.35);
      expect(w.drainEvents().some((e) => e.type === 'bump')).toBe(false);
    },
  );

  it('chooses by path, not distance, and points along the actual way around the wall', () => {
    const behind = makeStation(-1.6, -2.6, 0, 'behind-wall');
    const open = makeStation(3.9, 0.5, Math.PI, 'on-this-side');
    const level = makeTestLevel({
      stations: [behind.spec, open.spec],
      obstacles: [wall, ...behind.colliders, ...open.colliders],
    });
    const w = createWorld(level);
    w.debug.teleport(0.7, -2.1);
    w.debug.setBattery(0.25);
    expect(w.snapshot.station?.id).toBe('on-this-side');
    const w2 = createWorld(makeTestLevel({ obstacles: [wall] }));
    w2.debug.teleport(0.66, -2.1);
    w2.debug.setBattery(0.25);
    expect(w2.snapshot.hint.kind).toBe('station');
    expect(Math.cos(w2.snapshot.station!.arrow)).toBeGreaterThan(0.8);
    expect(w2.snapshot.hint.target!.z).toBeGreaterThan(1);
  });

  it.each<RobotKind>(['vacuum', 'mower'])(
    '%s sleeps, drives from a wall contact around the blocked line, charges and hands back control',
    (robot) => {
      const level = makeTestLevel({
        robot,
        obstacles: [wall],
        collectibles:
          robot === 'vacuum'
            ? [
                { id: 'on-route', kind: 'crumb', x: 0, z: 1.75 },
                { id: 'for-later', kind: 'crumb', x: 5, z: 3 },
              ]
            : [],
        stars: [{ id: 'turn', x: 0, z: 1.75 }],
      });
      const w = createWorld(level);
      const s = w.snapshot;
      const r = s.robot;
      w.debug.teleport(0.16 + r.radius, -2.5, -Math.PI / 2);
      w.debug.setBattery(0);
      w.setIntent({ dirX: 1, dirZ: 0, magnitude: 1 });
      for (let i = 0; i < 70; i++) w.step();
      expect(s.rescueStage).toBe('asleep');
      expect(r.x).toBeCloseTo(0.16 + r.radius);
      expect(r.z).toBe(-2.5);
      let highZ = r.z;
      let rollingDistance = 0;
      let sawParking = false;
      const events: SimEvent[] = [];
      for (let i = 0; i < TUNING.rescue.maxSeconds * 60 - 70 && s.phase !== 'charging'; i++) {
        const rolling = s.rescueStage === 'rolling';
        w.step();
        highZ = Math.max(highZ, r.z);
        sawParking ||= s.phase === 'parking';
        const stepDist = Math.hypot(r.x - r.prevX, r.z - r.prevZ);
        expect(stepDist).toBeLessThan(0.08);
        if (rolling) {
          expect(stepDist).toBeLessThanOrEqual(
            TUNING.robot[robot].maxSpeed * TUNING.rescue.speedScale * TUNING.dt + 1e-6,
          );
          rollingDistance += stepDist;
        }
        events.push(...w.drainEvents());
      }
      expect(s.phase).toBe('charging');
      expect(highZ).toBeGreaterThan(1 + r.radius);
      expect(rollingDistance).toBeGreaterThan(7);
      expect(sawParking).toBe(true);
      expect(s.progress.stars).toBe(1);
      if (robot === 'vacuum') expect(s.progress.collected).toBe(1);
      else expect(s.progress.coverage).toBeGreaterThan(0.05);
      for (let i = 0; i < 105; i++) w.step();
      expect(s.battery.level).toBeCloseTo(0.5);
      for (let i = 0; i < 105; i++) w.step();
      expect(s.battery.level).toBe(1);
      for (let i = 0; i < 120 && s.phase !== 'driving'; i++) w.step();
      expect(s.phase).toBe('driving');
      events.push(...w.drainEvents());
      expect(events.filter((e) => e.type === 'chargeTick').map((e) => e.segment)).toEqual([
        1, 2, 3, 4, 5,
      ]);
      expect(
        events
          .map((e) => e.type)
          .filter((t) =>
            [
              'batteryEmpty',
              'rescueStart',
              'rescueRolling',
              'parkStart',
              'chargeStart',
              'chargeFull',
              'undockStart',
            ].includes(t),
          ),
      ).toEqual([
        'batteryEmpty',
        'rescueStart',
        'rescueRolling',
        'parkStart',
        'chargeStart',
        'chargeFull',
        'undockStart',
      ]);
      const p = stationApproach(level.stations[0]);
      expect(r.z).toBeCloseTo(p.z);
      w.setIntent({ dirX: 0, dirZ: 1, magnitude: 1 });
      for (let i = 0; i < 110; i++) w.step();
      expect(r.z).toBeGreaterThan(p.z + 1);
      expect(sdAll(level.colliders, r.x, r.z)).toBeGreaterThanOrEqual(r.radius - 1e-8);
    },
  );
});
