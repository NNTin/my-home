import {
  EMEET_PIXY_CAMERA,
  HomeModel,
  MODEL_IDS,
  PERSON_MODEL_IDS,
  PIECE_MODEL_IDS,
  PIECE_MODEL_SIZES,
} from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import manifest from './assets/manifest.json';
import { modelRow, modelRows, modelUrl } from './assets';
import { playingFor } from './clips';

describe('the model assets', () => {
  it('are the models the shared schema names, each with its file', () => {
    expect(Object.keys(manifest).sort()).toEqual(
      [...MODEL_IDS, ...PERSON_MODEL_IDS, ...PIECE_MODEL_IDS].sort(),
    );
    expect(modelRows().map(([id]) => id)).toEqual([...MODEL_IDS]);
    expect(modelUrl('cat.chili')).toMatch(/chili\.glb$/);
    expect(modelUrl('cat.pepper')).toMatch(/pepper-coat\.webp$/);
    const pepper = modelRow('cat.pepper');
    expect(pepper?.base).toBe('cat.chili');
    expect(pepper?.clips).toBe(modelRow('cat.chili')?.clips);
  });

  it('give a pet a clip to idle and to walk, on a pose that is there', () => {
    for (const [id, row] of modelRows()) {
      if (row.kind !== 'pet') continue;
      for (const state of ['idle', 'walk'] as const) {
        const { pose, clip } = playingFor(row, state);
        expect(clip, `${id} ${state}`).toBeDefined();
        expect(row.poses, `${id} ${state}`).toHaveProperty(pose);
        if (clip) expect(row.clips[clip]?.pose).toBe(pose);
      }
      expect(row.clips.walk?.strideMetres, id).toBeGreaterThan(0);
    }
  });

  it("are there for every actor of the home, with the actor's resting state", () => {
    for (const actor of HomeModel.parse(structuredClone(homeJson)).actors ?? []) {
      const row = modelRow(actor.model);
      expect(row, actor.id).toBeDefined();
      expect(row?.states[actor.rest.state], actor.id).toBeDefined();
    }
  });

  it('give each cat a far mesh of at most a fifth of its triangles, which Pepper takes from Chili', () => {
    for (const [id, row] of modelRows()) {
      const stand = row.poses.stand;
      expect(stand?.far, id).toBeDefined();
      if (!stand?.far) continue;
      expect(stand.far.triangles).toBeLessThanOrEqual(stand.triangles / 5);
      expect(stand.far.triangles).toBeGreaterThan(1000);
      expect(stand.far.error).toBeGreaterThan(0);
      expect(stand.far.error).toBeLessThan(0.01);
    }
    expect(modelRow('cat.pepper')?.poses).toBe(modelRow('cat.chili')?.poses);
  });

  it('give each piece model the size its catalogue type is fixed to, with the nodes it turns', () => {
    for (const id of PIECE_MODEL_IDS) {
      const row = modelRow(id);
      expect(row?.kind, id).toBe('object');
      expect(modelUrl(id)).toMatch(/\.glb$/);
      const { width, height, depth } = PIECE_MODEL_SIZES[id];
      expect(row?.poses.rest?.size).toEqual([width, height, depth]);
    }
    expect(Object.keys(modelRow('electric.emeet-pixy')?.nodes ?? {})).toEqual([
      'base',
      'pan',
      'tilt',
      'lens',
    ]);
  });

  it("put a camera's pan, tilt and lens where its catalogue type turns and looks from", () => {
    const nodes = modelRow('electric.emeet-pixy')?.nodes;
    const { pivots, lensNode } = EMEET_PIXY_CAMERA;
    expect(nodes?.pan).toEqual({ parent: 'base', pivot: [...pivots.pan] });
    expect(nodes?.tilt).toEqual({ parent: 'pan', pivot: [...pivots.tilt] });
    expect(nodes?.[lensNode]).toEqual({ parent: 'tilt', pivot: [...pivots.lens] });
  });
});
