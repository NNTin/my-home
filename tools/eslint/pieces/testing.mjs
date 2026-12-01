import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { pieces } from './index.mjs';

const linter = new Linter();

export const linting = (rule) => {
  const config = [
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        globals: { ...globals.browser, ...globals.node },
      },
      plugins: { pieces },
      rules: { [`pieces/${rule}`]: 'error' },
    },
  ];
  return (code, file) =>
    linter
      .verify(code, config, file)
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `pieces/${rule}`;
      })
      .map((message) => message.message);
};
