import { defineConfig } from 'vitest/config';
import { propertyReport } from '../../packages/shared/test-fixtures/property';

export default defineConfig({
  test: { maxWorkers: 2, include: ['*/src/**/*.test.ts'], ...propertyReport() },
});
