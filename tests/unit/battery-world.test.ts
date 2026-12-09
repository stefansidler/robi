import { describe, expect, it } from 'vitest';
import { angleDiff, createWorld, sdAll, stationApproach, TUNING } from '../../src/sim';
import type { BatteryMode, IWorld, Phase } from '../../src/sim';
import { makeTestLevel } from './helpers/levels';

const stop = { dirX: 0, dirZ: 0, magnitude: 0 };
const east = { dirX: 1, dirZ: 0, magnitude: 1 };
function advance(w: IWorld, ticks: number): void {
  for (let i = 0; i < ticks; i++) w.step();
}
function until(w: IWorld, phase: Phase, maxTicks = 400): void {
  for (let i = 0; i < maxTicks && w.snapshot.phase !== phase; i++) w.step();
  expect(w.snapshot.phase).toBe(phase);
}

describe('battery and charging', () => {
  it('handles the final pickup on a natural empty-battery return without losing the win or charging twice', () => {
    const w = createWorld(
      makeTestLevel({
        collectibles: [{ id: 'last', kind: 'crumb', x: -4.5, z: 1.55 }],
        stars: [{ id: 'home-star', x: -4.5, z: -2.65 }],
      }),
      { batteryMode: 'frequent' },
    );
    w.debug.teleport(-4.5, 3, 0);
    w.debug.setBattery(0.00001);
    w.setIntent({ dirX: 0, dirZ: 1, magnitude: 1 });
    until(w, 'rescue', 3);
    until(w, 'celebrate', 20 * 60);
    expect(w.snapshot.progress).toMatchObject({ collected: 1, objectiveDone: true, stars: 1 });
    const events = w.drainEvents().map((e) => e.type);
    expect(events.indexOf('rescueRolling')).toBeLessThan(events.indexOf('objectiveDone'));
    expect(events.indexOf('objectiveDone')).toBeLessThan(events.indexOf('parkStart'));
    expect(events.at(-1)).toBe('docked');
    expect(events).not.toContain('chargeStart');
  });

  it.each<[BatteryMode, number]>([
    ['normal', 90],
    ['frequent', 45],
    ['relaxed', 150],
    ['off', Infinity],
  ])(
    '%s: no idle cost, correct full-speed drain, proportional half-speed drain',
    (mode, fullSeconds) => {
      const w = createWorld(makeTestLevel({ bounds: { x0: -6, x1: 30, z0: -4, z1: 4 } }), {
        batteryMode: mode,
      });
      w.debug.teleport(0, 0, Math.PI / 2);
      advance(w, 360);
      expect(w.snapshot.battery.level).toBe(1);
      w.setIntent(east);
      advance(w, 60);
      const before = w.snapshot.battery.level;
      advance(w, 120);
      expect(before - w.snapshot.battery.level).toBeCloseTo(2 / fullSeconds, 7);
      w.setIntent({ ...east, magnitude: 0.5 });
      advance(w, 60);
      const half = w.snapshot.battery.level;
      advance(w, 120);
      expect(half - w.snapshot.battery.level).toBeCloseTo((2 * 0.7) / fullSeconds, 7);
    },
  );

  it('has hysteresis, warns only on downward transitions, repeats a soft reminder, and slows when very low', () => {
    const w = createWorld(makeTestLevel());
    w.debug.teleport(0, 0, Math.PI / 2);
    w.debug.setBattery(0.3);
    expect(w.snapshot.battery.state).toBe('low');
    expect(w.snapshot.hint.kind).toBe('station');
    w.debug.setBattery(0.33);
    w.debug.setBattery(0.29);
    advance(w, 8 * 60);
    expect(w.drainEvents().filter((e) => e.type === 'batteryLow')).toEqual([
      { type: 'batteryLow' },
      { type: 'batteryLow', reminder: true },
    ]);
    w.debug.setBattery(0.12);
    w.debug.setBattery(0.16);
    expect(w.snapshot.battery.state).toBe('veryLow');
    w.setIntent(east);
    advance(w, 70);
    expect(w.snapshot.robot.speed).toBeCloseTo(TUNING.robot.vacuum.maxSpeed * 0.7, 4);
    w.debug.setBattery(0.19);
    expect(w.snapshot.battery.state).toBe('low');
    w.debug.setBattery(0.36);
    expect(w.snapshot.battery.state).toBe('good');
    w.debug.setBattery(0.3);
    const alerts = w
      .drainEvents()
      .map((e) => e.type)
      .filter((t) => t.startsWith('battery'));
    expect(alerts).toEqual(['batteryVeryLow', 'batteryLow']);
    w.debug.setBattery(0);
    expect(w.snapshot.phase).toBe('rescue');
    w.setBatteryMode('off');
    expect(w.snapshot.phase).toBe('driving');
    expect(w.snapshot.battery).toMatchObject({ state: 'good', level: 1, mode: 'off' });
    expect(w.snapshot.hint.kind).not.toBe('station');
  });

  it('leaves a 55% spawn without charging, arms only after leaving and grabs only below 80%', () => {
    const w = createWorld(makeTestLevel({ batteryStart: 0.55 }));
    const s = w.snapshot;
    const st = w.level.stations[0];
    const front = stationApproach(st);
    advance(w, 240);
    expect(s.robot).toMatchObject(st.park);
    expect(s.station?.armed).toBe(false);
    w.setIntent({ dirX: 0, dirZ: 1, magnitude: 1 });
    until(w, 'undocking');
    w.setIntent(stop);
    until(w, 'driving');
    expect(s.robot.z).toBeCloseTo(front.z);
    advance(w, 120);
    expect(s.station?.armed).toBe(false);
    expect(s.battery.level).toBe(0.55);
    w.setIntent({ dirX: 0, dirZ: 1, magnitude: 1 });
    advance(w, 100);
    expect(s.station?.armed).toBe(true);
    w.setIntent(stop);
    w.debug.setBattery(0.8);
    w.debug.teleport(front.x, front.z, Math.PI / 2);
    advance(w, 10);
    expect(s.phase).toBe('driving');
    expect(s.station?.armed).toBe(false);
    w.debug.setBattery(0.79);
    w.step();
    expect(s.phase).toBe('parking');
    for (let i = 0; i < 180 && s.phase === 'parking'; i++) {
      w.step();
      expect(Math.abs(angleDiff(s.robot.prevHeading, s.robot.heading))).toBeLessThanOrEqual(
        TUNING.robot.vacuum.turnRate * TUNING.dt + 1e-8,
      );
      expect(Math.hypot(s.robot.x - s.robot.prevX, s.robot.z - s.robot.prevZ)).toBeLessThan(0.09);
      expect(sdAll(w.level.colliders, s.robot.x, s.robot.z)).toBeGreaterThanOrEqual(
        s.robot.radius - 0.01,
      );
    }
    expect(s.phase).toBe('charging');
    advance(w, 44);
    expect(s.battery.level).toBeCloseTo(0.79 + (0.21 * 44) / 90);
    until(w, 'undocking');
    expect(s.battery).toMatchObject({ level: 1, segments: 5, charging: false });
    w.step();
    expect(s.robot.speed).toBeLessThan(0);
    until(w, 'driving');
    expect(s.robot.z).toBeCloseTo(front.z);
    w.debug.setBattery(0.5);
    advance(w, 120);
    expect(s.station?.armed).toBe(false);
    expect(s.phase).toBe('driving');
    const events = w.drainEvents();
    expect(events.filter((e) => e.type === 'chargeStart')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'chargeTick').map((e) => e.segment)).toEqual([5]);
    expect(events.filter((e) => e.type === 'chargeFull')).toHaveLength(1);
  });
});
