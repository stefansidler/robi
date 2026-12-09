import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true });

test('portrait touch play honors the grown-up hold and persists battery settings', async ({
  page,
  context,
}, info) => {
  await page.goto('/?test');
  const parent = page.getByTestId('parent');
  await parent.tap();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const cdp = await context.newCDPSession(page);
  const bounds = await parent.boundingBox();
  if (!bounds) throw new Error('Parent control is outside the viewport');
  const contact = (x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  const release = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await contact(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(page.getByRole('dialog')).toBeVisible();
  await release();
  await page.getByText('Off', { exact: true }).tap();
  await expect(page.getByTestId('battery-mode-off')).toBeChecked();
  await page.getByTestId('parent-close').tap();
  await page.reload();
  await page.getByTestId('title-start').tap();
  await page.getByTestId('robot-mower').tap();
  await page.getByTestId('level-front-lawn').tap();
  await page.waitForFunction(() => window.__robi?.snapshot.battery.mode === 'off');
  await expect(page.getByTestId('battery')).not.toBeVisible();
  const at = await page.evaluate(() => ({
    x: window.__robi!.snapshot.robot.x,
    z: window.__robi!.snapshot.robot.z,
  }));
  await contact(384, 535);
  await page.waitForFunction((p) => {
    const r = window.__robi!.snapshot.robot;
    return Math.hypot(r.x - p.x, r.z - p.z) > 1.85;
  }, at);
  await release();
  await page.screenshot({ path: info.outputPath('portrait-lawn.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
