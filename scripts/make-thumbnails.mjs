import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({
  // Writing each image into public/ must not reload the next photo in mid-capture.
  server: { host: '127.0.0.1', port: 0, strictPort: true, open: false, hmr: false, watch: null },
  logLevel: 'error',
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  const base = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
  page.on('pageerror', (e) => console.error(e));
  for (const dir of ['public/thumbs', 'public/icons']) await mkdir(dir, { recursive: true });
  async function shot(params, name, size) {
    if (size) await page.setViewportSize({ width: size, height: size });
    await page.goto(`${base}/gallery.html?${new URLSearchParams(params)}`);
    await page.waitForFunction(
      (id) => document.body.dataset.ready === id || document.body.dataset.error,
      params.level ?? params.asset,
    );
    const error = await page.locator('body').getAttribute('data-error');
    if (error) throw new Error(error);
    await page.locator('canvas').screenshot({ path: name });
    console.log(name);
  }
  const { LEVELS } = await server.ssrLoadModule('/src/levels/index.ts');
  for (const level of LEVELS) await shot({ level: level.id }, `public/thumbs/${level.thumb}.png`);
  for (const robot of ['vacuum', 'mower'])
    await shot({ asset: `robot_${robot}`, photo: '1' }, `public/thumbs/robot-${robot}.png`, 320);
  for (const size of [192, 512, 180])
    await shot(
      { asset: 'robot_vacuum', photo: '1' },
      `public/icons/${size === 180 ? 'apple-touch-icon' : `robi-${size}`}.png`,
      size,
    );
  await shot(
    { asset: 'robot_vacuum', photo: '1', maskable: '1' },
    'public/icons/robi-maskable.png',
    512,
  );
} finally {
  try {
    await browser?.close();
  } finally {
    await server.close();
  }
}
