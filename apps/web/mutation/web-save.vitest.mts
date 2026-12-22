import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vite.config';

export default defineConfig(async (env) => {
  const merged = mergeConfig(await base(env), { root: process.cwd(), test: { maxWorkers: 2 } });
  return {
    ...merged,
    test: { ...merged.test, include: ['src/save/*.test.ts', 'src/placements/sync.test.ts'] },
  };
});
