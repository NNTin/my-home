import { defineConfig } from 'vitest/config';
import { propertyReport } from './test-fixtures/property';

export default defineConfig({
  test: { maxWorkers: 2, ...propertyReport() },
});
