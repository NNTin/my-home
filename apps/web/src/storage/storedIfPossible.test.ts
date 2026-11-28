import { describe, expect, it } from 'vitest';
import { storedIfPossible } from './storedIfPossible';

describe('storedIfPossible', () => {
  it('runs the write and says it was stored', () => {
    const written: string[] = [];
    expect(storedIfPossible(() => written.push('on'))).toBe(true);
    expect(written).toEqual(['on']);
  });

  it('says it was not stored when the storage refuses the write, and throws nothing', () => {
    const refuse = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    expect(storedIfPossible(refuse)).toBe(false);
  });
});
