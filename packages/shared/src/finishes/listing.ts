import { exteriorAbout } from './definitions/exterior.about';
import { floorsAbout } from './definitions/floors.about';
import { groundAbout } from './definitions/ground.about';
import { partsAbout } from './definitions/parts.about';
import { wallsAbout } from './definitions/walls.about';
import { finishes, type FinishLibrary } from './library';
import { TEXTURE_LICENCE, TEXTURE_PROVIDERS, type FinishAbout, type ListedFinish } from './types';

const isTone = (factor: number): boolean => factor >= 0.5 && factor <= 1.5;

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
