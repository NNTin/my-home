import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { shaders } from './index.mjs';

const linter = new Linter();

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

export const linting = (rule) => {
  const config = [
    {
      files: ['**/*.{ts,tsx}'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      plugins: { shaders },
      rules: { [`shaders/${rule}`]: 'error' },
    },
  ];
  return (code, file) =>
    linter
      .verify(code, config, `${ROOT}${file}`)
      .filter((message) => {
        assert.ok(!message.fatal, message.message);
        return message.ruleId === `shaders/${rule}`;
      })
      .map((message) => message.message);
};
