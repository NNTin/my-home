import { hasPiece, providePiece } from '../catalog/registry';

const modules = import.meta.glob('../catalog/*/*/index.ts', { query: '?one' });
const one = new Map<string, Promise<void>>();

async function fetchedOne(typeId: string, path: string, load: () => Promise<unknown>) {
  try {
    providePiece(path, await load());
  } catch (error) {
    one.delete(typeId);
    throw error;
  }
}

const ready = Object.assign(Promise.resolve(), { status: 'fulfilled', value: undefined });

export function loadPiece(typeId: string): Promise<void> {
  if (hasPiece(typeId)) return ready;
  let found = one.get(typeId);
  if (found) return found;
  const path = `../catalog/${typeId.replace('.', '/')}/index.ts`;
  const load = modules[path];
  found = load ? fetchedOne(typeId, path, load) : Promise.resolve();
  one.set(typeId, found);
  return found;
}
