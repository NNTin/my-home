import {
  catalog,
  effectiveParams,
  footprintOf,
  footprintsOf,
  isOutdoorKind,
  isPlacedKind,
  seatOf,
  type CatalogType,
  type LoosePiece,
  type ParamValues,
  type Vec2,
} from '@my-home/shared';
import { box } from './parts';
import { pieces } from './registry';
import { sizeOf } from './furniture/size';
import type { Part, PieceEmitter } from './types';

export interface ItemSize {
  width: number;
  depth: number;
  height: number;
}

export type WallSnap = 'back' | 'any' | 'none';

export interface FurnitureType {
  id: string;
  type: CatalogType;
  name: string;
  category: string;
  snapping: WallSnap;
  outdoor: boolean;
  open: boolean;
  loose?: LoosePiece;
}

export interface ResolvedFurniture extends FurnitureType {
  values: ParamValues;
  size: ItemSize;
  standing: number;
  footprint: Vec2[];
  footprints: Vec2[][];
  parts: Part[];
  shadow?: Part[];
  emitters: PieceEmitter[];
}

export interface FurnitureCategory {
  name: string;
  types: FurnitureType[];
}

export interface FurnitureRegistry {
  categories: FurnitureCategory[];
  get(id: string): FurnitureType | undefined;
  resolve(id: string, props?: unknown): ResolvedFurniture | undefined;
}

export const UNKNOWN_SIZE: ItemSize = { width: 0.5, depth: 0.5, height: 0.5 };
const UNKNOWN_COLOR = '#9e9e9e';
const NO_EMITTERS: PieceEmitter[] = [];
const CACHE_LIMIT = 500;

export const unknownParts = (size = UNKNOWN_SIZE, color = UNKNOWN_COLOR): Part[] => [
  box([0, size.height / 2, 0], [size.width, size.height, size.depth], color, 'body'),
];

export function createFurniture(types: readonly CatalogType[] = catalog.types): FurnitureRegistry {
  const byId = new Map<string, FurnitureType>();
  for (const type of types) {
    if (!isPlacedKind(type)) continue;
    byId.set(type.id, {
      id: type.id,
      type,
      name: type.name,
      category: type.category ?? 'Other',
      snapping: type.snapping?.wall ?? 'none',
      outdoor: isOutdoorKind(type),
      open: type.footprint === 'none',
      ...(type.loose && { loose: type.loose }),
    });
  }
  const sorted = [...byId.values()]
    .filter((t) => !t.outdoor)
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const categories: FurnitureCategory[] = [];
  for (const type of sorted) {
    const last = categories.at(-1);
    if (last?.name === type.category) last.types.push(type);
    else categories.push({ name: type.category, types: [type] });
  }
  const get = (id: string) => byId.get(id);
  const resolve = (id: string, props: unknown): ResolvedFurniture | undefined => {
    const found = get(id);
    if (!found) return undefined;
    const { values } = effectiveParams(found.type, props);
    const size = sizeOf(values);
    const footprint = footprintOf(found.type, values);
    const footprints = footprintsOf(found.type, values);
    const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
    const piece = pieces.get(id);
    if (!piece) throw new Error(`Furniture type ${id} needs a piece`);
    const parts = piece.parts(values, ctx);
    const emitters = piece.emits?.(values, ctx) ?? NO_EMITTERS;
    const shadow = piece.shadow?.(values, ctx);
    const standing = seatOf(values) ?? size.height;
    return {
      ...found,
      values,
      size,
      standing,
      footprint,
      footprints,
      parts,
      ...(shadow && { shadow }),
      emitters,
    };
  };
  const cache = new Map<string, ResolvedFurniture | undefined>();
  const byValue = (id: string, props: unknown) => {
    const key = `${id}\u0000${props === undefined ? '' : JSON.stringify(props)}`;
    if (cache.has(key)) return cache.get(key);
    const resolved = resolve(id, props);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, resolved);
    return resolved;
  };
  const sameProps = new WeakMap<object, Map<string, ResolvedFurniture | undefined>>();
  return {
    categories,
    get,
    resolve(id, props) {
      if (props === null || typeof props !== 'object') return byValue(id, props);
      let known = sameProps.get(props);
      if (!known) {
        known = new Map<string, ResolvedFurniture | undefined>();
        sameProps.set(props, known);
      }
      if (known.has(id)) return known.get(id);
      const resolved = byValue(id, props);
      known.set(id, resolved);
      return resolved;
    },
  };
}

let made: FurnitureRegistry | undefined;
const built = () => (made ??= createFurniture());

export const furniture: FurnitureRegistry = {
  get categories() {
    return built().categories;
  },
  get: (id) => built().get(id),
  resolve: (id, props) => built().resolve(id, props),
};
