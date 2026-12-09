import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/db',
  test: {
    name: '@day-r/db',
    environment: 'node',
    include: ['test/**/*.spec.ts'],
    watch: false,
  },
});
