import { complexity } from './complexity.mjs';
import { maxComponentLines } from './max-component-lines.mjs';
import { maxDepth } from './max-depth.mjs';
import { maxLines } from './max-lines.mjs';
import { maxState } from './max-state.mjs';
import { noRootFile } from './no-root-file.mjs';

export const size = {
  rules: {
    complexity,
    'max-component-lines': maxComponentLines,
    'max-depth': maxDepth,
    'max-lines': maxLines,
    'max-state': maxState,
    'no-root-file': noRootFile,
  },
};

export const SIZE_RULES = [
  'size/max-lines',
  'size/max-component-lines',
  'size/max-state',
  'size/complexity',
  'size/max-depth',
  'size/no-root-file',
];

export const SIZE_BLOCKS = [
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    plugins: { size },
    rules: {
      'size/max-lines': 'error',
      'size/complexity': 'error',
      'size/max-depth': 'error',
      'size/no-root-file': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { size },
    rules: { 'size/max-component-lines': 'error', 'size/max-state': 'error' },
  },
];
