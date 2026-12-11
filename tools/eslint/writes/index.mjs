import { noDisable } from './no-disable.mjs';
import { noFailureStatus } from './no-failure-status.mjs';
import { noStatusLiterals } from './no-status-literals.mjs';
import { noTablesInRoutes } from './no-tables-in-routes.mjs';
import { parsedColumns } from './parsed-columns.mjs';
import { onlyInSavePath } from './only-in-save-path.mjs';
import { onlyInWriteModule } from './only-in-write-module.mjs';

export const writes = {
  rules: {
    'no-disable': noDisable,
    'no-failure-status': noFailureStatus,
    'no-status-literals': noStatusLiterals,
    'no-tables-in-routes': noTablesInRoutes,
    'only-in-save-path': onlyInSavePath,
    'only-in-write-module': onlyInWriteModule,
    'parsed-columns': parsedColumns,
  },
};

const TESTS = ['**/*.test.{ts,tsx}', 'apps/web/src/test/**', 'apps/web/src/test-setup.ts'];

const block = (files, ignores, rules) => ({
  files,
  ignores,
  plugins: { writes },
  rules: Object.fromEntries(rules.map((rule) => [`writes/${rule}`, 'error'])),
});

export const WRITES_BLOCKS = [
  block(['apps/api/src/**/*.ts', 'apps/web/src/**/*.{ts,tsx}'], [], ['no-disable']),
  block(['apps/api/src/**/*.ts'], ['apps/api/src/write/**'], ['only-in-write-module']),
  block(['apps/api/src/**/*.ts'], ['apps/api/src/core/errors.ts'], ['no-status-literals']),
  block(['apps/api/src/routes/**/*.ts'], [], ['no-tables-in-routes']),
  block(['apps/api/src/db/schema.ts', 'apps/api/src/db/*-schema.ts'], [], ['parsed-columns']),
  block(['apps/web/src/**/*.{ts,tsx}'], [...TESTS, 'apps/web/src/api/**'], ['no-failure-status']),
  block(
    ['apps/web/src/**/*.{ts,tsx}'],
    [...TESTS, 'apps/web/src/api/**', 'apps/web/src/save/**'],
    ['only-in-save-path'],
  ),
];
