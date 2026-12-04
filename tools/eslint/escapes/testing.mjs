import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { escapes } from './index.mjs';

const linter = new Linter();

export const linting = (rule, settings = {}) => {
  const config = [
    {
      files: ['**/*.ts', '**/*.tsx'],
      languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    },
    {
      files: ['**/*.{mjs,ts,tsx}'],
      settings,
      plugins: { escapes },
      rules: { [`escapes/${rule}`]: 'error' },
    },
  ];
  return (code, file = 'a.tsx') =>
    linter
      .verify(code, config, file)
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `escapes/${rule}`;
      })
      .map((message) => message.message);
};
