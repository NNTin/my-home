import { fileURLToPath } from 'node:url';
import { defaultSeedFiles } from '../src/paths';

export const mockHomeFile = fileURLToPath(
  new URL('../../../packages/shared/test-fixtures/mock-home.json', import.meta.url),
);

export const testSeedFiles = [...defaultSeedFiles, mockHomeFile];
