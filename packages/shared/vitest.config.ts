import { defineConfig } from 'vitest/config';
import { propertyReport } from './test-fixtures/property';

export default defineConfig({
  test: { maxWorkers: 2, setupFiles: ['./src/catalog/all-types.ts'], ...propertyReport() },
});
