import { expect, test } from '@playwright/test';

test('the toy shelf shows both robot models and their inspection controls', async ({ page }) => {
  test.skip(process.env.E2E_DEV !== '1', 'The shelf is for asset authors and is not shipped');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/gallery.html?asset=robot_vacuum');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'robot_vacuum');
  await page.getByLabel('Model', { exact: true }).selectOption('robot_mower');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'robot_mower');
  await page.getByLabel('Footprints and park spot').check();
  expect(await page.locator('output').textContent()).toContain('triangles');
  expect(errors).toEqual([]);
});
