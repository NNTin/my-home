import { catalog, TypeId, type CatalogType } from '@my-home/shared';
import type { PieceModule } from './types';

export interface PieceRegistry {
  get(id: string): PieceModule | undefined;
  all: PieceModule[];
}

const idOfPath = (path: string) => {
  const match = /(?:^|\/)([^/]+)\/([^/]+)\/index\.tsx?$/.exec(path);
  return match ? `${match[1]}.${match[2]}` : undefined;
};

function check(path: string, value: unknown): PieceModule {
  const fail = (message: string): never => {
    throw new Error(`Invalid piece module ${path}: ${message}`);
  };
  const m = (value as { default?: unknown } | undefined)?.default as
    Partial<PieceModule> | undefined;
  if (!m || typeof m !== 'object') return fail('expected `export default definePiece({...})`');
  if (typeof m.id !== 'string' || !TypeId.safeParse(m.id).success)
    fail('`id` must be a type id like "window.casement"');
  const expected = idOfPath(path);
  if (expected !== m.id) fail(`\`id\` "${m.id}" must match its folder ("${expected}")`);
  if (typeof m.parts !== 'function') fail('`parts` must be a function');
  if (typeof m.dimensions !== 'function') fail('`dimensions` must be a function');
  return m as PieceModule;
}

export function createPieces(
  files: Record<string, unknown>,
  types: readonly CatalogType[] = catalog.types,
): PieceRegistry {
  const byId = new Map<string, PieceModule>();
  for (const [path, file] of Object.entries(files)) {
    const piece = check(path, file);
    if (byId.has(piece.id)) throw new Error(`Duplicate piece module "${piece.id}" in ${path}`);
    byId.set(piece.id, piece);
  }
  const known = new Set<string>(types.map((t) => t.id));
  const extra = [...byId.keys()].filter((id) => !known.has(id));
  if (extra.length) throw new Error(`Piece modules without a catalogue type: ${extra.join(', ')}`);
  const missing = types.filter((t) => !byId.has(t.id)).map((t) => t.id);
  if (missing.length)
    throw new Error(`Catalogue types without a piece module: ${missing.join(', ')}`);
  return { get: (id) => byId.get(id), all: types.map((t) => byId.get(t.id)!) };
}

let make: (() => PieceRegistry) | undefined;
let loaded: PieceRegistry | undefined;
const single = new Map<string, PieceModule>();

export function providePieces(registry: () => PieceRegistry) {
  make = registry;
  loaded = undefined;
}

const made = () => (loaded ??= make?.());

export const hasPiece = (id: string) => {
  const registry = made();
  return registry ? registry.get(id) !== undefined : single.has(id);
};

export function providePiece(path: string, file: unknown) {
  const piece = check(path, file);
  single.set(piece.id, piece);
}

function built(): PieceRegistry {
  const registry = made();
  if (!registry)
    throw new Error(
      'The piece builders are not loaded: await loadPieces() (catalog/load.ts) first',
    );
  return registry;
}

export const pieces: PieceRegistry = {
  get: (id) => made()?.get(id) ?? single.get(id) ?? built().get(id),
  get all() {
    return built().all;
  },
};
