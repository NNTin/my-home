import { finishes } from '@my-home/shared';
import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { FinishMaterials, outdoorFinish } from './materials';
import { FinishTextures } from './textures';

const make = () =>
  new FinishMaterials(
    new FinishTextures(
      'desktop',
      () => new Promise<Texture>(() => undefined),
      (path) => `/assets/${path}`,
      1000,
    ),
  );

describe('the outdoor light of the finish materials', () => {
  it('is for a finish made for the facade, the roof or the ground, not for one that may be used inside', () => {
    for (const id of [
      'render.facade',
      'roof.clay-tile',
      'grass.lawn',
      'soil.plain',
      'paving.concrete-slab',
      'gravel.fine',
    ])
      expect(outdoorFinish(finishes.get(id)), id).toBe(true);
    for (const id of ['paint.plain', 'concrete.screed', 'tile.oak-look', 'plaster.fine'])
      expect(outdoorFinish(finishes.get(id)), id).toBe(false);
    expect(outdoorFinish(undefined)).toBe(false);
  });

  it('gives outdoor materials the sky and its intensity, made before or after, and leaves the rest to the scene', () => {
    const materials = make();
    const lawn = materials.material('grass.lawn');
    const wall = materials.material('paint.plain');
    const sky = new Texture();
    materials.setOutdoorMap(sky);
    materials.setOutdoorIntensity(0.4);
    const facade = materials.material('render.facade');
    for (const material of [lawn, facade]) {
      expect(material.envMap, material.name).toBe(sky);
      expect(material.envMapIntensity, material.name).toBe(0.4);
    }
    expect(wall.envMap).toBeNull();
    expect(wall.envMapIntensity).toBe(1);
    materials.setOutdoorIntensity(0);
    expect(lawn.envMapIntensity).toBe(0);
    materials.setOutdoorMap(null);
    expect(lawn.envMap).toBeNull();
    expect(materials.outdoorLight).toEqual({ map: null, intensity: 0 });
  });
});
