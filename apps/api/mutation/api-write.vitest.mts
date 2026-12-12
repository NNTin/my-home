import { mergeConfig } from 'vitest/config';
import base from '../vitest.config';
import { workerDatabase } from './worker-database';

const merged = mergeConfig(base, {
  root: process.cwd(),
  test: { env: await workerDatabase(), maxWorkers: 2, fileParallelism: false, testTimeout: 30_000 },
});

export default {
  ...merged,
  test: {
    ...merged.test,
    include: [
      'test/versioned-write.test.ts',
      'test/versioned-write.property.test.ts',
      'test/android-receipts.test.ts',
      'test/unreadable-stored.test.ts',
    ],
  },
};
