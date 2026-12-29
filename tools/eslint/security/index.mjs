import {
  identityHeadersInCore,
  noCorsHeader,
  noDisable,
  noDynamicCode,
  noHijack,
  onlyDeclaredPublicPaths,
} from './rules.mjs';

export const security = {
  rules: {
    'identity-headers-in-core': identityHeadersInCore,
    'no-cors-header': noCorsHeader,
    'no-disable': noDisable,
    'no-dynamic-code': noDynamicCode,
    'no-hijack': noHijack,
    'only-declared-public-paths': onlyDeclaredPublicPaths,
  },
};

const API = 'apps/api/src/**/*.ts';
const SERVICES = [API, 'apps/masks/src/**/*.ts', 'apps/render/src/**/*.mjs'];
const TESTS = ['**/*.test.{ts,mjs}'];

const block = (files, ignores, rules) => ({
  files,
  ignores: [...TESTS, ...ignores],
  plugins: { security },
  rules: Object.fromEntries(rules.map((rule) => [`security/${rule}`, 'error'])),
});

export const SECURITY_BLOCKS = [
  block(SERVICES, [], ['no-disable', 'no-dynamic-code']),
  block(SERVICES, ['apps/api/src/routes/public-path.ts'], ['no-cors-header']),
  block(
    [API],
    [
      'apps/api/src/routes/public-path.ts',
      'apps/api/src/routes/oauth.ts',
      'apps/api/src/mcp/route.ts',
    ],
    ['only-declared-public-paths'],
  ),
  block([API], ['apps/api/src/core/**'], ['identity-headers-in-core']),
  block([API], ['apps/api/src/routes/live.ts'], ['no-hijack']),
];
