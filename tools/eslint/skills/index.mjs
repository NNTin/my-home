import { ioThroughClient } from './io-through-client.mjs';
import { jsonThroughClient } from './json-through-client.mjs';
import { noDisable } from './no-disable.mjs';
import { noPhotoDelete } from './no-photo-delete.mjs';
import { noProcessExit } from './no-process-exit.mjs';

export const skills = {
  rules: {
    'io-through-client': ioThroughClient,
    'json-through-client': jsonThroughClient,
    'no-disable': noDisable,
    'no-photo-delete': noPhotoDelete,
    'no-process-exit': noProcessExit,
  },
};

const SOURCES = ['.claude/skills/*/src/**/*.ts'];
const TESTS = ['**/*.test.ts'];
const CLIENT = '.claude/skills/*/src/client/**';
const BROWSER_SCRIPTS = ['.claude/skills/*/scripts/**/*.mjs'];

const block = (files, ignores, rules) => ({
  files,
  ignores,
  plugins: { skills },
  rules: Object.fromEntries(rules.map((rule) => [`skills/${rule}`, 'error'])),
});

export const SKILLS_BLOCKS = [
  block(SOURCES, TESTS, ['no-disable', 'no-photo-delete', 'no-process-exit']),
  block(SOURCES, [...TESTS, CLIENT], ['io-through-client', 'json-through-client']),
  block(BROWSER_SCRIPTS, [], ['no-disable', 'no-photo-delete']),
];
