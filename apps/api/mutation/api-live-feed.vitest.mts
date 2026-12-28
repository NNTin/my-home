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
      'test/live.test.ts',
      'test/live-doors.test.ts',
      'test/live-feed.test.ts',
      'test/live-feed.property.test.ts',
      'test/live-last-known.test.ts',
      'test/live-status.test.ts',
      'test/live-identity.test.ts',
      'test/live-identity.property.test.ts',
      'test/live-agents.test.ts',
    ],
  },
};
