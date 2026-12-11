import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStored, removeStored, writeStored, type Schema } from './stored';

interface Named {
  v: 2;
  name: string;
}

const isNamed = (value: unknown): value is Named =>
  typeof value === 'object' &&
  value !== null &&
  'v' in value &&
  value.v === 2 &&
  'name' in value &&
  typeof value.name === 'string';

const Named: Schema<Named> = {
  safeParse: (value) =>
    isNamed(value)
      ? { success: true, data: value }
      : { success: false, error: { message: 'expected version 2' } },
  parse: (value) => {
    if (!isNamed(value)) throw new Error('expected version 2');
    return value;
  },
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('stored records', () => {
  it('reads what it wrote, and nothing once removed', () => {
    expect(writeStored('k', Named, { v: 2, name: 'a' })).toBe(true);
    expect(JSON.parse(localStorage.getItem('k') ?? 'null')).toEqual({ v: 2, name: 'a' });
    expect(readStored('k', Named)).toEqual({ kind: 'read', value: { v: 2, name: 'a' } });
    expect(removeStored('k')).toBe(true);
    expect(readStored('k', Named)).toEqual({ kind: 'absent' });
  });

  it('gives back an older version or broken JSON as unreadable, with what was stored', () => {
    localStorage.setItem('k', JSON.stringify({ v: 1, name: 'a' }));
    expect(readStored('k', Named)).toEqual({
      kind: 'unreadable',
      raw: { v: 1, name: 'a' },
      error: 'expected version 2',
    });
    localStorage.setItem('k', '{');
    expect(readStored('k', Named)).toEqual({ kind: 'unreadable', raw: '{', error: 'not JSON' });
  });

  it('never writes a record its schema refuses', () => {
    const refusing: Schema<Named> = {
      ...Named,
      parse: () => {
        throw new Error('refused');
      },
    };
    expect(() => writeStored('k', refusing, { v: 2, name: 'a' })).toThrow('refused');
    expect(localStorage.getItem('k')).toBeNull();
  });

  it('reads nothing and writes nothing when storage throws', () => {
    const denied = () => {
      throw new Error('denied');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(denied);
    expect(readStored('k', Named)).toEqual({ kind: 'absent' });
    expect(writeStored('k', Named, { v: 2, name: 'a' })).toBe(false);
    expect(removeStored('k')).toBe(false);
  });
});
