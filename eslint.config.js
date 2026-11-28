import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { COMMENT_RULES, comments } from './tools/eslint/comments.mjs';
import { importLayers } from './tools/eslint/import-layers.mjs';
import * as layers from './tools/eslint/layers.mjs';

export default tseslint.config(
  {
    ignores: [
      '**/dist/',
      '**/coverage/',
      '**/.data/',
      'apps/api/drizzle/',
      'packages/sakuga-vfx/*',
      '!packages/sakuga-vfx/test/',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    plugins: { 'import-layers': importLayers({ repo: import.meta.dirname, ...layers }) },
    rules: { 'import-layers/order': 'error', 'import-layers/no-cycle': 'error' },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    plugins: { comments },
    rules: Object.fromEntries(COMMENT_RULES.map((rule) => [rule, 'warn'])),
  },
  prettier,
);
