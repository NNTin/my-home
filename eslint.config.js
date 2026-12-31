import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { COMMENT_RULES, comments } from './tools/eslint/comments.mjs';
import { ESCAPES_BLOCKS } from './tools/eslint/escapes/index.mjs';
import { hud } from './tools/eslint/hud-colours.mjs';
import { importLayers } from './tools/eslint/import-layers.mjs';
import * as layers from './tools/eslint/layers.mjs';
import { PIECES_BLOCKS } from './tools/eslint/pieces/index.mjs';
import { SECURITY_BLOCKS } from './tools/eslint/security/index.mjs';
import { SHADERS_BLOCKS } from './tools/eslint/shaders/index.mjs';
import { SIZE_BLOCKS } from './tools/eslint/size/index.mjs';
import { SKILLS_BLOCKS } from './tools/eslint/skills/index.mjs';
import { STALE_ASYNC_RULES, staleAsync } from './tools/eslint/stale-async/index.mjs';
import { WAITS_BLOCKS } from './tools/eslint/waits/index.mjs';
import { WRITES_BLOCKS } from './tools/eslint/writes/index.mjs';

const PAGE_GLOBALS = {
  'camera-smoke.mjs': ['window', 'document'],
  'catalog-smoke.mjs': ['document', 'window', 'caches'],
  'cold-start.mjs': ['window', 'document', 'MutationObserver', 'PerformanceObserver', 'Event'],
  'click-readout.mjs': [
    'window',
    'document',
    'location',
    'history',
    'customElements',
    'performance',
    'Element',
    'ShadowRoot',
  ],
  'compass-smoke.mjs': ['window', 'screen', 'DeviceOrientationEvent', 'document'],
  'compass-view.mjs': ['document', 'window'],
  'gl-tally.mjs': [
    'window',
    'document',
    'performance',
    'WebGL2RenderingContext',
    'HTMLCanvasElement',
  ],
  'overlay-shots.mjs': ['document'],
  'page-profile.mjs': ['window', 'PerformanceObserver'],
  'perf-drag.mjs': ['window', 'requestAnimationFrame'],
  'perf-first-use.mjs': ['window'],
  'perf-plan.mjs': ['document'],
  'perf-smoke.mjs': ['document', 'window'],
  'perf-walk.mjs': ['document', 'window', 'performance', 'MutationObserver'],
  'reference.mjs': ['document'],
  'curtain-checks.mjs': ['document'],
  'cutaway-controls.mjs': ['window'],
  'full-sheet.mjs': ['document', 'Node'],
  'phone-layout.mjs': ['document', 'Node', 'window'],
  'walk-requests.mjs': ['document', 'window'],
  'signed-out-look.mjs': ['document', 'getComputedStyle', 'Event'],
  'light-smoke.mjs': ['document', 'window'],
  'light-frames.mjs': ['window'],
  'light-pose.mjs': ['window'],
  'light-stride.mjs': ['document', 'window', 'performance'],
  'live-agents-check.mjs': ['document', 'window', 'MutationObserver'],
  'live-exit-trace.mjs': ['window'],
  'live-exit-timing.mjs': ['window'],
  'live-move-trace.mjs': ['document', 'window', 'MutationObserver'],
  'live-pages.mjs': ['document', 'window'],
  'live-roster-trace.mjs': ['document'],
  'live-viewers.mjs': ['document', 'window'],
  'live-walker.mjs': ['document', 'window'],
  'mcp-app-smoke.mjs': ['document', 'window', 'Image', 'getComputedStyle'],
  'mobile-layout.mjs': ['document'],
  'mobile-smoke.mjs': ['document', 'window', 'WebGL2RenderingContext', 'MutationObserver'],
  'mobile-textures.mjs': ['window'],
  'scene.mjs': ['document', 'window'],
  'smoke-page.mjs': [
    'document',
    'window',
    'MutationObserver',
    'performance',
    'Element',
    'WebGL2RenderingContext',
  ],
  'screenshot.mjs': ['document'],
  'visual-diff.mjs': ['Image', 'ImageData', 'document'],
  'waits.mjs': ['document', 'window', 'requestAnimationFrame'],
  'walk-smoke.mjs': ['document', 'window'],
  'walk-steering.mjs': ['document'],
  'walk-tiers.mjs': ['document', 'window'],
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
    rules: { 'react-hooks/exhaustive-deps': 'error' },
  },
  {
    files: ['apps/web/**/*.tsx'],
    plugins: { hud },
    rules: { 'hud/no-style-colour': 'error' },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    plugins: { hud },
    rules: { 'hud/no-browser-box': 'error' },
  },
  {
    files: ['apps/web/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    plugins: { hud },
    rules: { 'hud/no-emoji-label': 'error' },
  },
  {
    files: ['tools/info-tips/shoot.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'document',
          'window',
          'localStorage',
          'sessionStorage',
          'MutationObserver',
          'StorageEvent',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    files: ['apps/render/src/page.mjs'],
    languageOptions: { globals: { window: 'readonly', document: 'readonly' } },
  },
  ...Object.entries(PAGE_GLOBALS).map(([file, names]) => ({
    files: [`.claude/skills/*/scripts/${file}`],
    languageOptions: { globals: Object.fromEntries(names.map((name) => [name, 'readonly'])) },
  })),
  {
    files: ['apps/api/src/routes/**/*.ts', 'apps/web/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'apps/web/src/test/**', 'apps/web/src/test-setup.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'zod',
              message:
                'API request and response shapes live in packages/shared: import the schema from @my-home/shared, or add it there.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/test/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='listen']",
          message:
            'An api test calls the app with app.inject (fastify.inject), never a listening server: injector() in test/helpers.ts.',
        },
      ],
    },
  },
  {
    files: [
      'apps/web/src/**/*.test.{ts,tsx}',
      'apps/web/src/test/**/*.{ts,tsx}',
      'apps/web/src/test-setup.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@react-three/fiber',
              importNames: ['Canvas'],
              message:
                'Web tests run in jsdom without WebGL: test the scene description, or mock the canvas.',
            },
            {
              name: 'three',
              importNames: ['WebGLRenderer'],
              message:
                'Web tests run in jsdom without WebGL: test the scene description, or mock the renderer.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='getContext'][arguments.0.value=/^webgl/]",
          message: 'Web tests run in jsdom without WebGL: never ask for a WebGL context.',
        },
      ],
    },
  },
  {
    plugins: { 'import-layers': importLayers({ repo: import.meta.dirname, ...layers }) },
    rules: { 'import-layers/order': 'error', 'import-layers/no-cycle': 'error' },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/scope/scope.ts'],
    plugins: { 'stale-async': staleAsync },
    rules: Object.fromEntries(STALE_ASYNC_RULES.map((rule) => [rule, 'error'])),
  },
  ...WRITES_BLOCKS,
  ...SECURITY_BLOCKS,
  ...WAITS_BLOCKS,
  ...PIECES_BLOCKS,
  ...SHADERS_BLOCKS,
  ...SKILLS_BLOCKS,
  ...ESCAPES_BLOCKS,
  ...SIZE_BLOCKS,
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    ignores: ['packages/sakuga-vfx/**'],
    plugins: { comments },
    rules: Object.fromEntries(COMMENT_RULES.map((rule) => [rule, 'error'])),
  },
  prettier,
);
