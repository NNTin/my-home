import { describe, expect, it } from 'vitest';
import { codeOf, messageOf } from '../src/core/errors';

describe('a caught value, narrowed', () => {
  it('gives the message of an Error and the text of anything else thrown', () => {
    expect(messageOf(new Error('broken'))).toBe('broken');
    expect(messageOf('a string')).toBe('a string');
    expect(messageOf(undefined)).toBe('undefined');
  });

  it('gives the code of a system error, and nothing for a value without one', () => {
    expect(codeOf(Object.assign(new Error('missing'), { code: 'ENOENT' }))).toBe('ENOENT');
    expect(codeOf(new Error('no code'))).toBeUndefined();
    expect(codeOf(null)).toBeUndefined();
    expect(codeOf('ENOENT')).toBeUndefined();
  });
});
