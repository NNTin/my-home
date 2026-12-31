import { noDisable } from './no-disable.mjs';
import { registered } from './registered.mjs';

export const shaders = {
  rules: { registered, 'no-disable': noDisable },
};

const WEB = ['apps/web/src/**/*.{ts,tsx}'];
const TESTS = ['apps/web/src/**/*.test.{ts,tsx}', 'apps/web/src/test/**'];

export const SHADERS_BLOCKS = [
  {
    files: WEB,
    ignores: TESTS,
    plugins: { shaders },
    rules: { 'shaders/registered': 'error', 'shaders/no-disable': 'error' },
  },
];
