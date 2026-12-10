import { expect, test, type Page } from '@playwright/test';
import { LevelBot } from '../../src/dev/bot';
import type { Intent, IWorld, RobotKind } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';

declare global {
  interface Window {
    __robi?: IWorld;
  }
}

test.use({ viewport: { width: 900, height: 640 } });
const adventures = {
  vacuum: ['living-room', 'kitchen', 'kids-room', 'big-house', 'family-home', 'mansion'],
  mower: [
    'front-lawn',
    'flower-garden',
    'pond-yard',
    'playground-park',
    'apple-orchard',
    'big-park',
  ],
} as const;

async function enter(page: Page, robot: RobotKind, capture?: (name: string) => Promise<void>) {
  await page.goto('/?test');
  await expect(page.getByTestId('title-start')).toBeVisible();
  await capture?.('title');
  await page.getByTestId('title-start').click();
  await capture?.('robots');
  await page.getByTestId(`robot-${robot}`).click();
  const first = page.getByTestId(`level-${adventures[robot][0]}`);
  await capture?.('levels');
  await first.click();
  await page.waitForFunction(() => !!window.__robi);
}

async function finishByDriving(page: Page) {
  const { level, batteryMode } = await page.evaluate(() => ({
    level: window.__robi!.level,
    batteryMode: window.__robi!.snapshot.battery.mode,
  }));
  const shadow = createWorld(level, { batteryMode });
  const bot = new LevelBot(level);
  const tape: Intent[] = [];
  while (shadow.snapshot.phase !== 'celebrate' && tape.length < 60 * 600) {
    const intent = { ...bot.next(shadow.snapshot) };
    tape.push(intent);
    shadow.setIntent(intent);
    shadow.step();
    shadow.drainEvents();
  }
  expect(shadow.snapshot.phase, bot.describe(shadow.snapshot)).toBe('celebrate');
  // Replay only steering inputs against the actual browser simulation. Never teleport or set progress.
  await page.evaluate((commands) => {
    const world = window.__robi!;
    for (const command of commands) {
      world.setIntent(command);
      world.step();
      if (world.snapshot.phase === 'celebrate') break;
      world.drainEvents(); // Don't play minutes of sounds in one animation frame.
    }
    if (world.snapshot.phase !== 'celebrate')
      throw new Error(`Replay ended in ${world.snapshot.phase}`);
    for (let i = 0; i < 181; i++) world.step();
  }, tape);
  await expect(page.getByTestId('complete')).toBeVisible();
}

test('switches behind a moving robot without restarting and remembers the view for the other robot', async ({
  page,
}, info) => {
  await page.goto('/?test');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByText('Kleine Helfer. Große Abenteuer.')).toBeVisible();
  await page.getByTestId('title-start').click();
  await page.getByTestId('robot-vacuum').click();
  await page.getByTestId('level-living-room').click();
  await page.waitForFunction(() => !!window.__robi);
  const toggle = page.getByTestId('camera');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveAttribute('title', 'Zur Ansicht hinter dem Roboter wechseln');
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction(() => window.__robi!.snapshot.progress.collected > 0);
  await page.keyboard.up('ArrowDown');
  await page.waitForFunction(() => Math.abs(window.__robi!.snapshot.robot.speed) < 0.02);
  const before = await page.evaluate(() => ({
    z: window.__robi!.snapshot.robot.z,
    score: window.__robi!.snapshot.progress.collected,
  }));
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAttribute('title', 'Zur Draufsicht wechseln');
  expect(await page.evaluate(() => window.__robi!.snapshot.progress.collected)).toBe(before.score);
  // The vacuum is headed toward +Z; up in the chase view is down in the overhead view.
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction((z) => window.__robi!.snapshot.robot.z > z + 0.75, before.z);
  await page.keyboard.up('ArrowUp');
  await page.screenshot({ path: info.outputPath('vacuum-chase.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, 'mower');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const dock = await page.evaluate(() => window.__robi!.level.stations[0].park);
  const touch = await page.context().newCDPSession(page);
  // The station shot faces the open bay: the lawn in front of it fills the lower screen.
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 195, y: 700 }],
  });
  await page.waitForFunction((z) => window.__robi!.snapshot.robot.z > z + 1.2, dock.z);
  // Once out, the chase view puts the lawn ahead of the robot in the upper screen.
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: 195, y: 295 }],
  });
  await page.waitForFunction((z) => window.__robi!.snapshot.robot.z > z + 2.2, dock.z);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.screenshot({ path: info.outputPath('mower-chase.png') });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction((z) => window.__robi!.snapshot.robot.z > z + 3.2, dock.z);
  await page.keyboard.up('ArrowDown');
});

for (const robot of ['vacuum', 'mower'] as const) {
  test(`all six ${robot} levels render and can be driven to the celebration`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await enter(page, robot, async (name) => {
      await page.screenshot({ path: info.outputPath(`${name}.png`) });
    });
    for (const [i, id] of adventures[robot].entries()) {
      await page.waitForFunction((id) => window.__robi?.level.id === id, id);
      const picture = await page
        .locator('canvas')
        .screenshot({ path: info.outputPath(`${id}.png`) });
      const colors = await page.evaluate(async (data) => {
        const bitmap = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${data}`)).blob(),
        );
        const ctx = document.createElement('canvas').getContext('2d')!;
        ctx.drawImage(
          bitmap,
          bitmap.width * 0.15,
          bitmap.height * 0.23,
          bitmap.width * 0.7,
          bitmap.height * 0.55,
          0,
          0,
          48,
          32,
        );
        const rgba = ctx.getImageData(0, 0, 48, 32).data;
        const swatches = new Set<number>();
        for (let k = 0; k < rgba.length; k += 4)
          swatches.add((rgba[k] >> 4) * 256 + (rgba[k + 1] >> 4) * 16 + (rgba[k + 2] >> 4));
        bitmap.close();
        return swatches.size;
      }, picture.toString('base64'));
      expect(colors, `painted playfield for ${id}`).toBeGreaterThan(20);
      await finishByDriving(page);
      if (i === 0) await page.screenshot({ path: info.outputPath('complete.png') });
      if (i < adventures[robot].length - 1) await page.getByTestId('next').click();
    }
    expect(errors).toEqual([]);
  });
}

test('one-handed steering, battery warnings and automatic rescue give control back', async ({
  page,
}, info) => {
  await enter(page, 'vacuum');
  const start = await page.evaluate(() => window.__robi!.level.stations[0].park);
  const dx = -Math.sin(start.heading),
    dz = -Math.cos(start.heading);
  const key =
    Math.abs(dx) > Math.abs(dz)
      ? dx > 0
        ? 'ArrowRight'
        : 'ArrowLeft'
      : dz > 0
        ? 'ArrowDown'
        : 'ArrowUp';
  await page.keyboard.down(key);
  await page.waitForFunction((p) => {
    const r = window.__robi!.snapshot.robot;
    return Math.hypot(r.x - p.x, r.z - p.z) > 1.95;
  }, start);
  await page.keyboard.up(key);
  await page.waitForFunction(() => Math.abs(window.__robi!.snapshot.robot.speed) < 0.02);
  const before = await page.evaluate(() => window.__robi!.snapshot.robot);
  await page.mouse.move(660, 395);
  await page.mouse.down();
  await page.waitForFunction((p) => {
    const r = window.__robi!.snapshot.robot;
    return Math.hypot(r.x - p.x, r.z - p.z) > 0.4;
  }, before);
  await page.mouse.up();
  await page.evaluate(() => window.__robi!.debug.setBattery(0.24));
  await expect(page.getByTestId('battery')).toHaveAttribute('data-state', 'low');
  await expect(page.getByTestId('battery')).toHaveAttribute('data-segments', '2');
  await page.waitForFunction(() => window.__robi!.snapshot.hint.kind === 'station');
  await page.screenshot({ path: info.outputPath('low-battery.png') });
  const kept = await page.evaluate(() => {
    const w = window.__robi!;
    w.debug.setBattery(0);
    return w.snapshot.progress.collected;
  });
  expect(await page.evaluate(() => window.__robi!.snapshot.phase)).toBe('rescue');
  await page.screenshot({ path: info.outputPath('rescue.png') });
  await page.evaluate(() => {
    const w = window.__robi!;
    for (let i = 0; i < 60 * 20 && w.snapshot.phase !== 'charging'; i++) w.step();
  });
  await page.waitForFunction(() => window.__robi!.snapshot.phase === 'charging');
  await expect(page.getByTestId('battery')).toHaveAttribute('data-charging', 'true');
  await page.screenshot({ path: info.outputPath('charging.png') });
  await page.evaluate(() => {
    const w = window.__robi!;
    for (let i = 0; i < 60 * 8 && w.snapshot.phase !== 'driving'; i++) w.step();
  });
  const s = await page.evaluate(() => window.__robi!.snapshot);
  expect(s.phase).toBe('driving');
  expect(s.battery.level).toBeCloseTo(1, 2);
  expect(s.progress.collected).toBeGreaterThanOrEqual(kept);
});

test('a child can drive back into the open dock for a voluntary recharge', async ({ page }) => {
  await enter(page, 'vacuum');
  const dockZ = await page.evaluate(() => window.__robi!.level.stations[0].park.z);
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction((z) => window.__robi!.snapshot.robot.z > z + 3.1, dockZ);
  await page.keyboard.up('ArrowDown');
  const collected = await page.evaluate(() => {
    const w = window.__robi!;
    w.debug.setBattery(0.28);
    return w.snapshot.progress.collected;
  });
  expect(collected).toBeGreaterThan(0);
  await expect(page.getByTestId('battery')).toHaveAttribute('data-state', 'low');
  await page.keyboard.down('ArrowUp');
  await expect(page.getByTestId('battery')).toHaveAttribute('data-charging', 'true');
  await page.keyboard.up('ArrowUp');
  await page.waitForFunction(
    () =>
      window.__robi!.snapshot.phase === 'driving' && window.__robi!.snapshot.battery.level > 0.99,
  );
  expect(
    await page.evaluate(() => window.__robi!.snapshot.progress.collected),
  ).toBeGreaterThanOrEqual(collected);
});
