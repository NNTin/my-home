import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import globals from 'globals';
import { waits } from './index.mjs';

const linter = new Linter();

export const linting = (rule) => {
  const config = [
    {
      files: ['**/*.mjs'],
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        globals: { ...globals.node, ...globals.browser },
      },
      plugins: { waits },
      rules: { [`waits/${rule}`]: 'error' },
    },
  ];
  return (code, file = 'smoke.mjs') =>
    linter
      .verify(code, config, file)
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `waits/${rule}`;
      })
      .map((message) => message.message);
};
