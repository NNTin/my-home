import { everyType } from './every-type.mjs';
import { noDisable } from './no-disable.mjs';
import { pure } from './pure.mjs';

export const pieces = {
  rules: { 'every-type': everyType, 'no-disable': noDisable, pure },
};

const MODULES = ['apps/web/src/catalog/*/*/index.ts'];
const PROPERTY_TEST = ['apps/web/src/catalog/properties.test.ts', 'apps/web/src/test/pieces/*.ts'];
const ITS_OWN_TEST = ['apps/web/src/test/pieces/*.test.ts'];

const block = (files, ignores, rules) => ({
  files,
  ignores,
  plugins: { pieces },
  rules: Object.fromEntries(rules.map((rule) => [`pieces/${rule}`, 'error'])),
});

export const PIECES_BLOCKS = [
  block([...MODULES, ...PROPERTY_TEST], [], ['no-disable']),
  block(MODULES, [], ['pure']),
  block(PROPERTY_TEST, ITS_OWN_TEST, ['every-type']),
];
