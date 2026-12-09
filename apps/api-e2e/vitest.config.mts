import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/api-e2e',
  test: {
    name: 'api-e2e',
    watch: false,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    exclude: ['src/ingestion/**/*.spec.ts'],
    passWithNoTests: false,
    testTimeout: 10_000,
    reporters: ['default'],
  },
}));
