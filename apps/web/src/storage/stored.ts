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

function storageOf(storage: Storage | undefined): Storage | undefined {
  try {
    return storage ?? globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readStored<T>(key: string, schema: Schema<T>, storage?: Storage): Stored<T> {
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
  storage?: Storage,
): boolean {
  const json = JSON.stringify(schema.parse(value));
  return storedIfPossible(() => storageOf(storage)?.setItem(key, json));
}

export function removeStored(key: string, storage?: Storage): boolean {
  return storedIfPossible(() => storageOf(storage)?.removeItem(key));
}
