import { exteriorAbout } from './definitions/exterior.about';
import { floorsAbout } from './definitions/floors.about';
import { groundAbout } from './definitions/ground.about';
import { partsAbout } from './definitions/parts.about';
import { wallsAbout } from './definitions/walls.about';
import { finishes, type FinishLibrary } from './library';
import { LEAST_STAGGER, rowPitch, tilePitch } from './tiles';
import {
  TEXTURE_LICENCE,
  TEXTURE_PROVIDERS,
  type Finish,
  type FinishAbout,
  type FinishTiles,
  type ListedFinish,
} from './types';

const isTone = (factor: number): boolean => factor >= 0.5 && factor <= 1.5;

const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-6;
const isCount = (n: number) => Number.isInteger(n) && n >= 1;

function tilesProblem(tiles: FinishTiles, finish: Finish): string | undefined {
  const { sourceMetres, length, width, joint, perRow, rows, jointColor } = tiles;
  if (!(width > 0 && width <= length && length <= sourceMetres))
    return 'a tile is no wider than long and fits the source';
  if (!(joint > 0 && joint <= 0.01)) return 'a joint is more than 0 and at most 1 cm';
  if (!isCount(perRow) || !isCount(rows)) return 'the tiles per row and the rows are counts';
  if (tilePitch(tiles) < 2 * LEAST_STAGGER) return 'a tile is long enough to stagger the rows';
  if (!/^#[0-9a-f]{6}$/.test(jointColor)) return 'the joint colour is #rrggbb';
  if (!near(finish.tileSize, perRow * tilePitch(tiles)))
    return 'the tile size is the tiles and joints of one row';
  if (!near(finish.tileHeight, rows * rowPitch(tiles)))
    return 'the tile height is the rows and their joints';
  return undefined;
}

export function createFinishListing(
  library: FinishLibrary,
  about: Readonly<Record<string, FinishAbout>>,
): ListedFinish[] {
  for (const id of Object.keys(about))
    if (!library.get(id)) throw new Error(`Invalid finish "${id}": described, but not defined`);
  return library.finishes.map((finish) => {
    const fail = (message: string): never => {
      throw new Error(`Invalid finish "${finish.id}": ${message}`);
    };
    const said = about[finish.id] ?? fail('a finish needs a description');
    if (said.description.trim() === '') fail('a finish needs a description');
    const { source } = said;
    if (!finish.texture) {
      if (source !== undefined) fail('a plain finish has no source');
    } else {
      const from = source ?? fail('a textured finish needs a source');
      if (!TEXTURE_PROVIDERS.includes(from.provider)) fail('the source must be a CC0 library');
      if (from.licence !== TEXTURE_LICENCE) fail(`the licence must be ${TEXTURE_LICENCE}`);
      if (from.assetId.trim() === '' || !/^https:\/\/\S+$/.test(from.url))
        fail('the source needs an asset id and an https URL');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from.fetched)) fail('the fetch date is yyyy-mm-dd');
      if (from.crop !== undefined && !(from.crop > 0 && from.crop <= 1))
        fail('the crop is a share from 0 to 1');
      if (from.tone !== undefined && ![from.tone.brightness, from.tone.saturation].every(isTone))
        fail('the tone’s brightness and saturation are factors from 0.5 to 1.5');
      const tiled = from.tiles && tilesProblem(from.tiles, finish);
      if (tiled) fail(tiled);
    }
    return { ...finish, ...said };
  });
}

export function joinAbout(
  groups: readonly Readonly<Record<string, FinishAbout>>[],
): Record<string, FinishAbout> {
  const joined: Record<string, FinishAbout> = {};
  for (const group of groups) {
    for (const [id, said] of Object.entries(group)) {
      if (id in joined) throw new Error(`Invalid finish "${id}": described twice`);
      joined[id] = said;
    }
  }
  return joined;
}

export const finishListing: readonly ListedFinish[] = createFinishListing(
  finishes,
  joinAbout([floorsAbout, wallsAbout, exteriorAbout, groundAbout, partsAbout]),
);
