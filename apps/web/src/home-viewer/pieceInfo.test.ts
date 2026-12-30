import { HomeModel, HomeSeed, type ParamValues } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { scenePieces } from '../placements/focus';
import { pieceInfoOf } from './pieceInfo';

const model = HomeModel.parse(structuredClone(homeJson));
const seed = HomeSeed.parse(structuredClone(seedJson));
const scene = buildHome(
  model,
  new Map<string, ParamValues>(seed.openingOverrides.map((o) => [o.useId, o.params])),
);
const pieces = scenePieces(scene);
const info = (id: string) => pieceInfoOf(scene, pieces.get(id), model.id);

describe('the selected piece', () => {
  it('names the curtain of a window that hangs one, with the seed’s value', () => {
    expect(info('window-souterrain-living-room-south')?.curtain).toEqual({
      id: 'window-souterrain-living-room-south',
      closed: 0,
    });
  });

  it('has no curtain for a door, nor for a window without one', () => {
    const door = scene.openings.find((o) => o.type === 'door');
    const bare = scene.openings.find((o) => o.type === 'window' && o.values.curtain === 'none');
    expect(door && info(door.id)?.curtain).toBeUndefined();
    expect(bare && info(bare.id)).toBeDefined();
    expect(bare && info(bare.id)?.curtain).toBeUndefined();
  });

  it('is nothing when nothing is selected', () => {
    expect(pieceInfoOf(scene, undefined, model.id)).toBeUndefined();
  });
});
