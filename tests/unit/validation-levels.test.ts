import { expect, it } from 'vitest';
import { validateLevel, type RescueSample } from '../../src/levels/validate';
import { distToRectEdge, sdAll } from '../../src/sim/geometry';
import { robotTuning, TUNING } from '../../src/sim/tuning';
import type { SimLevel } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { makeTestLevel } from './helpers/levels';

function forceEmpty(level: SimLevel, p: RescueSample): void {
  // Independent worlds: this is the only test path allowed to set a pose/battery.
  const world = createWorld(level, { batteryMode: 'frequent' });
  const s = world.snapshot;
  world.debug.teleport(p.x, p.z, p.heading);
  const context = () =>
    `${level.id} from ${p.reason} (${p.x.toFixed(3)}, ${p.z.toFixed(3)}) ` +
    `heading ${p.heading.toFixed(2)}: ${s.time.toFixed(2)}s, ${s.phase}/${s.rescueStage}, ` +
    `now (${s.robot.x.toFixed(3)}, ${s.robot.z.toFixed(3)})`;
  expect(Math.hypot(s.robot.x - p.x, s.robot.z - p.z), context()).toBeLessThan(0.001);
  world.debug.setBattery(0);
  const started = s.time;
  const milestones: string[] = [];
  let homeTime = Infinity;
  let full = false;
  let controlled = false;
  const max = TUNING.rescue.maxSeconds;
  const afterDock =
    TUNING.battery.chargeSecondsFull +
    TUNING.station.fullPauseSeconds +
    TUNING.station.undockSeconds +
    0.5;
  for (let i = 0; i <= Math.ceil((max + afterDock) / TUNING.dt); i++) {
    const stage = s.rescueStage;
    world.step();
    if (stage !== null) {
      const displacement = Math.hypot(s.robot.x - s.robot.prevX, s.robot.z - s.robot.prevZ);
      const allowed = robotTuning(level.robot).maxSpeed * TUNING.rescue.speedScale * TUNING.dt;
      if (displacement > allowed + 1e-6) throw new Error(`Discontinuous rescue: ${context()}`);
      if (stage === 'asleep' && s.rescueStage === 'asleep' && displacement > 1e-9)
        throw new Error(`Robot moved in its sleep: ${context()}`);
    }
    for (const event of world.drainEvents()) {
      if (
        [
          'rescueStart',
          'rescueRolling',
          'parkStart',
          'chargeStart',
          'chargeFull',
          'undockStart',
        ].includes(event.type)
      )
        milestones.push(event.type);
      if (event.type === 'chargeStart') {
        homeTime = s.time - started;
        const dock = level.stations.find((d) => d.id === event.stationId);
        expect(dock, context()).toBeDefined();
        expect(
          Math.hypot(s.robot.x - dock!.park.x, s.robot.z - dock!.park.z),
          context(),
        ).toBeLessThan(0.01);
      }
      if (event.type === 'chargeFull') full = true;
    }
    if (!Number.isFinite(homeTime) && s.time - started > max) break;
    if (full && s.phase === 'driving') {
      controlled = true;
      break;
    }
  }
  expect(homeTime, context()).toBeLessThanOrEqual(max);
  expect(milestones, context()).toEqual([
    'rescueStart',
    'rescueRolling',
    'parkStart',
    'chargeStart',
    'chargeFull',
    'undockStart',
  ]);
  expect(controlled && s.battery.level >= 0.999, context()).toBe(true);
}

it('rescues a vacuum in the fixture from distant floor and physical margins', () => {
  const level = makeTestLevel();
  for (const sample of validateLevel(level).rescueSamples) forceEmpty(level, sample);
});

it('validates the full shipped registry, not an empty or partial level list', async () => {
  const { LEVELS, levelsFor } = await import('../../src/levels');
  expect(new Set(LEVELS.map((l) => l.id)).size).toBe(12);
  for (const robot of ['vacuum', 'mower'] as const) {
    expect(levelsFor(robot).map((l) => l.number)).toEqual([1, 2, 3, 4, 5, 6]);
  }
});

for (const robot of ['vacuum', 'mower'] as const) {
  for (const number of [1, 2, 3, 4, 5, 6]) {
    it(`${robot} ${number} has accessible objectives, wide routes and a station within reserve`, async () => {
      const { levelsFor } = await import('../../src/levels');
      const level = levelsFor(robot).find((l) => l.number === number);
      expect(level, `Missing ${robot} level ${number}`).toBeDefined();
      expect(validateLevel(level!).errors).toEqual([]);
    });
    it(`${robot} ${number} rescues distant and margin starts within ${TUNING.rescue.maxSeconds}s`, async () => {
      const { levelsFor } = await import('../../src/levels');
      const level = levelsFor(robot).find((l) => l.number === number);
      expect(level, `Missing ${robot} level ${number}`).toBeDefined();
      const { rescueSamples } = validateLevel(level!);
      expect(
        rescueSamples.length,
        `${level!.id}: insufficient sample positions`,
      ).toBeGreaterThanOrEqual(4);
      const { bounds, colliders } = level!.sim;
      const radius = robotTuning(robot).radius;
      expect(
        rescueSamples.some(
          (p) =>
            Math.min(distToRectEdge(bounds, p.x, p.z), sdAll(colliders, p.x, p.z)) <
            radius + TUNING.nav.margin,
        ),
        `${level!.id}: no starts inside the planner's clearance margin`,
      ).toBe(true);
      for (const p of rescueSamples) forceEmpty(level!.sim, p);
    }, 30_000);
  }
}
