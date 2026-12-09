import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  test: {
    name: 'ingestion-e2e',
    environment: 'node',
    include: ['src/ingestion/**/*.spec.ts'],
    watch: false,
    testTimeout: 45_000,
    hookTimeout: 30_000,
  },
});
