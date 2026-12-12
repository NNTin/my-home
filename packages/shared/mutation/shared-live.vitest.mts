import { mergeConfig } from 'vitest/config';
import base from '../vitest.config';

const merged = mergeConfig(base, { root: process.cwd(), test: { maxWorkers: 2 } });

export default { ...merged, test: { ...merged.test, include: ['src/live/*.test.ts'] } };
