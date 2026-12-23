import { defineConfig } from 'vitest/config';
import { propertyReport } from '../../packages/shared/test-fixtures/property';

export default defineConfig({
  test: {
    fileParallelism: false,
    maxWorkers: 2,
    testTimeout: 15_000,
    hookTimeout: 30_000,
    ...propertyReport(),
  },
});
