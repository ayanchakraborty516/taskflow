import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Run database integration suites sequentially to ensure deterministic table isolation
    fileParallelism: false,
    testTimeout: 15000,
    hookTimeout: 25000,
  },
});
