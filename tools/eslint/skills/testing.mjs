import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { skills } from './index.mjs';

const linter = new Linter();

export const linting = (rule) => {
  const config = [
    {
      files: ['**/*.mjs', '**/*.ts', '**/*.tsx'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { ecmaFeatures: { jsx: true } },
        ecmaVersion: 'latest',
        sourceType: 'module',
        globals: { ...globals.node, ...globals.browser },
      },
      plugins: { skills },
      rules: { [`skills/${rule}`]: 'error' },
    },
  ];
  return (code, file = 'command.ts') =>
    linter
      .verify(code, config, file)
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `skills/${rule}`;
      })
      .map((message) => message.message);
};
