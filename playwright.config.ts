import { defineConfig, devices } from '@playwright/test';

// E2E runs against the production build served by `vite preview` (this is what ships).
// Run `npm run build` first, or use the dev server with E2E_DEV=1 (no build, no typecheck needed).
// E2E_PORT picks another port, so several people/agents can run E2E side by side.
const useDev = process.env.E2E_DEV === '1';
const port = Number(process.env.E2E_PORT ?? (useDev ? 5173 : 4173));

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        // Headless Chromium has no GPU: SwiftShader gives us WebGL2.
        launchOptions: {
          args: [
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist',
          ],
        },
      },
    },
  ],
  webServer: {
    command: useDev
      ? `npm run dev -- --port ${port} --strictPort --bypass-lock`
      : `npm run preview -- --port ${port} --strictPort --bypass-lock`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
