import { HomeModel, MODEL_IDS } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import manifest from './assets/manifest.json';
import { modelRow, modelRows, modelUrl } from './assets';
import { playingFor } from './clips';

describe('the model assets', () => {
  it('are the models the shared schema names, each with its file', () => {
    const actors = Object.entries(manifest).filter(([, row]) => row.kind !== 'object');
    expect(actors.map(([id]) => id).sort()).toEqual([...MODEL_IDS].sort());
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
});
