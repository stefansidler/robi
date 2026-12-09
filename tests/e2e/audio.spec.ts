import { expect, test } from '@playwright/test';

test('the battery warnings, charge notes and robot beep render audible waveforms', async ({
  page,
}) => {
  test.skip(process.env.E2E_DEV !== '1', 'Uses the Vite module entry and an OfflineAudioContext');
  await page.goto('/');
  const peaks = await page.evaluate(async () => {
    const moduleUrl = new URL('/src/audio/sfx.ts', location.href).href;
    const { SfxPlayer } = (await import(moduleUrl)) as typeof import('../../src/audio/sfx');
    const events = [
      { type: 'beep', note: 2 },
      { type: 'batteryLow' },
      { type: 'chargeTick', level: 0.6, segment: 3 },
    ] as const;
    const levels = [];
    for (const event of events) {
      const ctx = new OfflineAudioContext(1, 44100, 44100);
      const sfx = new SfxPlayer({
        ctx,
        noise: ctx.createBuffer(1, 1024, ctx.sampleRate),
        random: () => 0.5,
        bus: ctx.destination,
        duck: () => {},
      });
      sfx.handle(event);
      const data = (await ctx.startRendering()).getChannelData(0);
      levels.push(data.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0));
      sfx.dispose();
    }
    return levels;
  });
  for (const peak of peaks) {
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThan(1);
  }
});
