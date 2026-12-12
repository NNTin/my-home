import { storedIfPossible } from './storedIfPossible';

export interface Schema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { message: string } };
  parse(value: unknown): T;
}

export type Stored<T> =
  | { kind: 'absent' }
  | { kind: 'read'; value: T }
  | { kind: 'unreadable'; raw: unknown; error: string };

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storageOf<S extends Partial<Store>>(
  storage: S | 'session' | undefined,
): S | Storage | undefined {
  try {
    if (storage === 'session') return globalThis.sessionStorage;
    return storage ?? globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readStored<T>(
  key: string,
  schema: Schema<T>,
  storage?: Pick<Store, 'getItem'> | 'session',
): Stored<T> {
  let raw: string | null | undefined;
  try {
    raw = storageOf(storage)?.getItem(key);
  } catch {
    return { kind: 'absent' };
  }
  if (raw === null || raw === undefined) return { kind: 'absent' };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: 'unreadable', raw, error: 'not JSON' };
  }
  const parsed = schema.safeParse(value);
  return parsed.success
    ? { kind: 'read', value: parsed.data }
    : { kind: 'unreadable', raw: value, error: parsed.error.message };
}

export function writeStored<T>(
  key: string,
  schema: Schema<T>,
  value: T,
  storage?: Pick<Store, 'setItem'> | 'session',
): boolean {
  const json = JSON.stringify(schema.parse(value));
  return storedIfPossible(() => storageOf(storage)?.setItem(key, json));
}

export function removeStored(
  key: string,
  storage?: Pick<Store, 'removeItem'> | 'session',
): boolean {
  return storedIfPossible(() => storageOf(storage)?.removeItem(key));
}

export const storedValue = <T>(stored: Stored<T>): T | undefined =>
  stored.kind === 'read' ? stored.value : undefined;
