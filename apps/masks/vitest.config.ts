import { defineConfig } from 'vitest/config';
import { propertyReport } from '../../packages/shared/test-fixtures/property';

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], maxWorkers: 2, ...propertyReport() },
});
