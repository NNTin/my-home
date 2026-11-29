import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { COMMENT_RULES, comments } from './tools/eslint/comments.mjs';
import { hud } from './tools/eslint/hud-colours.mjs';
import { importLayers } from './tools/eslint/import-layers.mjs';
import * as layers from './tools/eslint/layers.mjs';

const PAGE_GLOBALS = {
  'camera-smoke.mjs': ['window', 'document'],
  'catalog-smoke.mjs': ['document', 'window', 'caches'],
  'compass-smoke.mjs': ['window', 'screen', 'DeviceOrientationEvent'],
  'mobile-smoke.mjs': ['document', 'window', 'WebGL2RenderingContext'],
  'scene.mjs': ['document', 'window'],
  'visual-diff.mjs': ['Image', 'ImageData', 'document'],
  'walk-smoke.mjs': ['document'],
};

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
    files: ['apps/web/**/*.tsx'],
    plugins: { hud },
    rules: { 'hud/no-style-colour': 'error' },
  },
  ...Object.entries(PAGE_GLOBALS).map(([file, names]) => ({
    files: [`.claude/skills/my-home-environments/scripts/${file}`],
    languageOptions: { globals: Object.fromEntries(names.map((name) => [name, 'readonly'])) },
  })),
  {
    plugins: { 'import-layers': importLayers({ repo: import.meta.dirname, ...layers }) },
    rules: { 'import-layers/order': 'error', 'import-layers/no-cycle': 'error' },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    ignores: ['packages/sakuga-vfx/**'],
    plugins: { comments },
    rules: Object.fromEntries(COMMENT_RULES.map((rule) => [rule, 'error'])),
  },
  prettier,
);
