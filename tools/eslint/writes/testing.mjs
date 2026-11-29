import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { writes } from './index.mjs';

const linter = new Linter();

export const linting = (rule) => {
  const config = [
    {
      files: ['**/*.ts', '**/*.tsx'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { ecmaFeatures: { jsx: true } },
        globals: { ...globals.browser, ...globals.node },
      },
      plugins: { writes },
      rules: { [`writes/${rule}`]: 'error' },
    },
  ];
  return (code, file = 'a.tsx') =>
    linter
      .verify(code, config, file)
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `writes/${rule}`;
      })
      .map((message) => message.message);
};
