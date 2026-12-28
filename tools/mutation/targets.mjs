import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const REPORTS = 'reports/mutation';
export const WORKERS = 2;

export const TARGETS = {
  'shared-live': {
    package: 'packages/shared',
    mutate: ['src/live/index.ts'],
    tests: ['src/live/*.test.ts'],
  },
  'api-live-feed': {
    package: 'apps/api',
    mutate: ['src/live/feed.ts:1-273', 'src/live/fields.ts', 'src/live/limit.ts'],
    tests: [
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
    postgres: true,
  },
  'api-live-status': {
    package: 'apps/api',
    mutate: ['src/live/feed.ts:274-', 'src/live/doors.ts'],
    tests: [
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
    postgres: true,
  },
  'api-live-backups': {
    package: 'apps/api',
    mutate: ['src/live/backups.ts'],
    tests: ['test/live-backups.test.ts'],
    postgres: true,
  },
  'api-write': {
    package: 'apps/api',
    mutate: ['src/write/index.ts'],
    tests: [
      'test/versioned-write.test.ts',
      'test/versioned-write.property.test.ts',
      'test/android-receipts.test.ts',
      'test/unreadable-stored.test.ts',
    ],
    postgres: true,
  },
  'web-scope': {
    package: 'apps/web',
    mutate: ['src/scope/scope.ts'],
    tests: ['src/scope/*.test.ts', 'src/scope/*.test.tsx'],
  },
  'web-save': {
    package: 'apps/web',
    mutate: ['src/save/loop.ts', 'src/save/attempt.ts'],
    tests: ['src/save/*.test.ts', 'src/placements/sync.test.ts'],
  },
  'web-escape': {
    package: 'apps/web',
    mutate: ['src/keys/escape.ts'],
    tests: ['src/keys/escape.test.ts'],
  },
  'web-operations-1': {
    package: 'apps/web',
    mutate: ['src/editor/operations.ts:1-321'],
    tests: ['src/editor/*.test.ts', 'src/editor/*.test.tsx'],
  },
  'web-operations-2': {
    package: 'apps/web',
    mutate: ['src/editor/operations.ts:322-'],
    tests: ['src/editor/*.test.ts', 'src/editor/*.test.tsx'],
  },
};

export const mutateEntries = (target) =>
  target.mutate.map((entry) => {
    const range = /^(.*):(\d+)-(\d*)$/.exec(entry);
    return range
      ? { file: range[1], from: Number(range[2]), to: range[3] ? Number(range[3]) : Infinity }
      : { file: entry, from: 1, to: Infinity };
  });

export const linesIn = (text) => text.replace(/\n$/, '').split('\n').length;
export const lineCount = (file) => linesIn(readFileSync(path.join(REPO, file), 'utf8'));

export const strykerMutate = (target, lines = lineCount) =>
  target.mutate.map((entry) => {
    const [{ file, from, to }] = mutateEntries({ mutate: [entry] });
    if (!/:\d+-\d*$/.test(entry)) return entry;
    return `${file}:${from}-${to === Infinity ? lines(`${target.package}/${file}`) : to}`;
  });

const targetOf = (name) => {
  const target = TARGETS[name];
  if (!target) throw new Error(`No mutation target "${name}" (${Object.keys(TARGETS).join(', ')})`);
  return target;
};

export const vitestConfigOf = (name) => `${targetOf(name).package}/mutation/${name}.vitest.mts`;
export const reportFile = (name) => path.join(REPO, REPORTS, `${name}.json`);

export function strykerConfig(name, env = process.env) {
  const target = targetOf(name);
  return {
    testRunner: 'vitest',
    plugins: ['@stryker-mutator/vitest-runner'],
    vitest: {
      configFile: path.join(REPO, vitestConfigOf(name)),
      related: false,
    },
    mutate: strykerMutate(target),
    ignoreStatic: true,
    mutator: { excludedMutations: target.excludedMutations ?? [] },
    checkers: [],
    coverageAnalysis: 'perTest',
    concurrency: WORKERS,
    inPlace: env.GITHUB_ACTIONS === 'true' || env.MUTATION_IN_PLACE === '1',
    reporters: ['clear-text', 'json', 'progress'],
    jsonReporter: { fileName: reportFile(name) },
    cleanTempDir: 'always',
    timeoutMS: 60_000,
    dryRunTimeoutMinutes: 10,
  };
}
