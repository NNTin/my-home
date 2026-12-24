import { HexColor } from './color';
import { exterior } from './definitions/exterior';
import { floors } from './definitions/floors';
import { ground } from './definitions/ground';
import { parts } from './definitions/parts';
import { walls } from './definitions/walls';
import { FINISH_SURFACES, FinishId, TEXTURE_MAPS, type Finish, type FinishTexture } from './types';

export interface FinishLibrary {
  finishes: readonly Finish[];
  get(id: string): Finish | undefined;
}

const unit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
const unique = (list: readonly unknown[]) => new Set(list).size === list.length;

function setProblem(
  finish: Finish,
  texture: FinishTexture,
  sets: Map<string, Finish>,
): string | undefined {
  const owner = sets.get(texture.id);
  if (texture.sharedWith === undefined) {
    if (owner) return `texture set "${texture.id}" belongs to another finish`;
    sets.set(texture.id, finish);
    return undefined;
  }
  if (owner?.id !== texture.sharedWith)
    return `texture set "${texture.id}" is not the set of "${texture.sharedWith}"`;
  if (owner.texture?.maps.join() !== texture.maps.join())
    return `a shared texture set is drawn with the maps of "${owner.id}"`;
  return undefined;
}

function tileProblem(finish: Finish): string | undefined {
  const sized = finish.tileSize !== undefined || finish.tileHeight !== undefined;
  if (!finish.texture) return sized ? 'a plain finish has no tile size' : undefined;
  if (!(finish.tileSize !== undefined && finish.tileSize > 0))
    return 'a textured finish needs a tile size in metres';
  if (finish.tileHeight !== undefined && !(finish.tileHeight > 0))
    return 'the tile height is in metres';
  return undefined;
}

export function createFinishLibrary(finishes: readonly Finish[]): FinishLibrary {
  const byId = new Map<string, Finish>();
  const sets = new Map<string, Finish>();
  for (const finish of finishes) {
    const fail = (message: string): never => {
      throw new Error(`Invalid finish "${finish.id}": ${message}`);
    };
    if (!FinishId.safeParse(finish.id).success) fail('the id must look like "material.name"');
    if (byId.has(finish.id)) fail('duplicate id');
    if (finish.name.trim() === '') fail('a finish needs a name');
    if (!unique(finish.surfaces) || finish.surfaces.some((s) => !FINISH_SURFACES.includes(s)))
      fail('surfaces must be distinct kinds of surface');
    if (HexColor.safeParse(finish.tint).data !== finish.tint)
      fail(`tint ${finish.tint} is not a lower-case #rrggbb colour`);
    if (!unit(finish.roughness) || !unit(finish.metalness))
      fail('roughness and metalness are numbers from 0 to 1');
    const { texture } = finish;
    if (texture) {
      if (!/^[a-z][a-z0-9-]*$/.test(texture.id)) fail(`texture set id "${texture.id}" is invalid`);
      const taken = setProblem(finish, texture, sets);
      if (taken) fail(taken);
      if (!unique(texture.maps) || texture.maps.some((m) => !TEXTURE_MAPS.includes(m)))
        fail('texture maps must be distinct');
      if (!texture.maps.includes('normal')) fail('every texture set has a normal map');
    }
    const tile = tileProblem(finish);
    if (tile) fail(tile);
    byId.set(finish.id, finish);
  }
  return { finishes: [...byId.values()], get: (id) => byId.get(id) };
}

export const finishes = createFinishLibrary([
  ...floors,
  ...walls,
  ...exterior,
  ...ground,
  ...parts,
]);

export function partFinishProblem(
  id: string,
  library: FinishLibrary = finishes,
): string | undefined {
  const finish = library.get(id);
  if (!finish) return `"${id}" is not a finish of the library`;
  if (!finish.surfaces.includes('part')) return `the finish "${id}" is not for parts`;
  return undefined;
}
