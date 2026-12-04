import { exception } from './exception.mjs';
import { noCaughtCast } from './no-caught-cast.mjs';
import { noDoubleCast } from './no-double-cast.mjs';
import { noNonNull } from './no-non-null.mjs';

export const escapes = {
  rules: {
    exception,
    'no-caught-cast': noCaughtCast,
    'no-double-cast': noDoubleCast,
    'no-non-null': noNonNull,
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
    files: ['**/*.{ts,tsx}'],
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
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    plugins: { escapes },
    rules: { 'escapes/exception': 'error' },
  },
];
