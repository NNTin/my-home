import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import { TYPE_AWARE_RULES } from './tools/eslint/escapes/index.mjs';

export default tseslint.config({
  files: [
    'apps/web/src/**/*.{ts,tsx}',
    'apps/api/src/**/*.ts',
    'apps/api/test/**/*.ts',
    'packages/shared/src/**/*.ts',
    '.claude/skills/*/src/**/*.ts',
  ],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
  },
  linterOptions: { reportUnusedDisableDirectives: 'off' },
  plugins: { '@typescript-eslint': tseslint.plugin, 'react-hooks': reactHooks },
  rules: Object.fromEntries(TYPE_AWARE_RULES.map((rule) => [rule, 'error'])),
});
