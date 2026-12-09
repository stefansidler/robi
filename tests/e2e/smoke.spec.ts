import { expect, test } from '@playwright/test';

test('page loads and headless Chromium offers WebGL2', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('Robi');

  const webgl2 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    return gl ? gl.getParameter(gl.VERSION) : null;
  });
  expect(webgl2).toContain('WebGL 2');
  expect(errors).toEqual([]);
});
