import { defineConfig } from 'vitest/config';

// Relative base so the build works from any host or sub-path (and as an installable PWA).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: false,
    // A test session must keep its mounted level when fixtures or screenshots are written.
    ...(process.env.E2E_DEV === '1' ? { hmr: false, watch: null } : {}),
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
  },
});
