import { exception } from './exception.mjs';
import { noCaughtCast } from './no-caught-cast.mjs';
import { noDoubleCast } from './no-double-cast.mjs';
import { noNonNull } from './no-non-null.mjs';
import { noParseCast } from './no-parse-cast.mjs';

export const escapes = {
  rules: {
    exception,
    'no-caught-cast': noCaughtCast,
    'no-double-cast': noDoubleCast,
    'no-non-null': noNonNull,
    'no-parse-cast': noParseCast,
  },
};

export const RATCHETED_RULES = [
  'escapes/no-double-cast',
  'escapes/no-non-null',
  'escapes/no-caught-cast',
  '@typescript-eslint/consistent-type-assertions',
  '@typescript-eslint/no-explicit-any',
  '@typescript-eslint/ban-ts-comment',
  'escapes/exception',
];

export const ESCAPES_BLOCKS = [
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    plugins: { escapes },
    rules: {
      'escapes/no-double-cast': 'error',
      'escapes/no-non-null': 'error',
      'escapes/no-caught-cast': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' },
      ],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true, 'ts-check': false },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    ignores: ['**/*.test.{ts,tsx,mts,cts}', '**/test/**'],
    plugins: { escapes },
    rules: { 'escapes/no-parse-cast': 'error' },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    plugins: { escapes },
    rules: { 'escapes/exception': 'error' },
  },
];

export const TYPE_AWARE_RULES = [
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
  '@typescript-eslint/no-unsafe-assignment',
  '@typescript-eslint/no-unsafe-member-access',
  '@typescript-eslint/no-unsafe-call',
  '@typescript-eslint/no-unsafe-return',
  '@typescript-eslint/no-unsafe-argument',
  '@typescript-eslint/no-unnecessary-type-assertion',
  '@typescript-eslint/switch-exhaustiveness-check',
];
