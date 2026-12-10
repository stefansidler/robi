import { describe, expect, it } from 'vitest';
import { LevelBot } from '../../src/dev/bot';
import { TUNING } from '../../src/sim/tuning';
import type { BatteryMode, SimLevel } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { makeStation, makeTestLevel } from './helpers/levels';

function play(level: SimLevel, batteryMode: BatteryMode) {
  const world = createWorld(level, { batteryMode });
  const bot = new LevelBot(level);
  // Give turns, detours and recharges time, but never let a stalled playthrough pass.
  const maxSteps = bot.maxSteps;
  let charges = 0;
  let distance = 0;
  let objective = false;
  let docked = false;
  for (let i = 0; i < maxSteps; i++) {
    const s = world.snapshot;
    world.setIntent(bot.next(s));
    world.step();
    distance += Math.hypot(s.robot.x - s.robot.prevX, s.robot.z - s.robot.prevZ);
    for (const e of world.drainEvents()) {
      if (e.type === 'rescueStart' || e.type === 'batteryEmpty')
        throw new Error(`Unexpected ${e.type}: ${bot.describe(s)}`);
      if (e.type === 'chargeFull') charges++;
      if (e.type === 'objectiveDone') objective = true;
      if (e.type === 'docked') docked = true;
    }
    if (s.phase === 'celebrate') {
      const detail = bot.describe(s);
      expect(s.progress.objectiveDone && objective && docked, detail).toBe(true);
      if (level.robot === 'vacuum')
        expect(s.progress.collected, detail).toBe(level.collectibles.length);
      else
        expect(s.progress.coverage, detail).toBeGreaterThanOrEqual(
          level.mow?.finishAt ?? TUNING.mow.finishAt,
        );
      expect(distance, detail).toBeGreaterThan(TUNING.station.approachRadius);
      expect(
        level.stations.some((d) => Math.hypot(s.robot.x - d.park.x, s.robot.z - d.park.z) < 0.01),
        detail,
      ).toBe(true);
      return { steps: i + 1, charges, distance };
    }
  }
  throw new Error(`Did not complete in ${maxSteps} steps: ${bot.describe(world.snapshot)}`);
}

describe('bot driving fixtures', () => {
  it('routes around a partition, recharges, and repeats the same physical playthrough', () => {
    const level = makeTestLevel({
      batteryStart: 0.36,
      obstacles: [{ kind: 'box', x: 0, z: -1, hw: 0.3, hd: 3, rot: 0 }],
    });
    const result = play(level, 'frequent');
    expect(result.charges).toBeGreaterThan(0);
    expect(play(level, 'frequent')).toEqual(result);
  });

  it('mows around a non-grass island and returns home through the real dock', () => {
    // The test vacuum dock's back wall would overlap the larger mower; use a clear mower pad.
    const level = makeTestLevel({
      robot: 'mower',
      stations: [makeStation(-4.5, -2.5).spec],
      batteryStart: 0.4,
      obstacles: [{ kind: 'circle', x: 0.3, z: -0.5, r: 1.1 }],
    });
    expect(play(level, 'frequent').charges).toBeGreaterThan(0);
  });

  it('finds an uncut ribbon between regular mowing lanes', () => {
    const level = makeTestLevel({
      robot: 'mower',
      stations: [makeStation(-4.5, -2.5).spec],
      mow: { area: { x0: -4, x1: 4, z0: 0.85, z1: 1.1 } },
    });
    play(level, 'normal');
  });
});

for (const robot of ['vacuum', 'mower'] as const) {
  for (const number of [1, 2, 3, 4, 5, 6]) {
    for (const mode of ['normal', 'frequent'] as const) {
      it(`${robot} ${number} completes on ${mode} without a rescue`, async () => {
        const { levelsFor } = await import('../../src/levels');
        const level = levelsFor(robot).find((l) => l.number === number);
        expect(level, `Missing ${robot} level ${number}`).toBeDefined();
        play(level!.sim, mode);
      }, 30_000);
    }
  }
}
