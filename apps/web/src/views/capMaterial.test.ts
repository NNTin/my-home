import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { FinishMaterials, outdoorFinish } from '../finishes/materials';
import { FinishTextures } from '../finishes/textures';
import { finishes } from '@my-home/shared';
import { CAP_FINISH, capMaterial, syncCap } from './caps';

const make = () =>
  new FinishMaterials(
    new FinishTextures(
      'desktop',
      () => new Promise<Texture>(() => undefined),
      (path) => `/assets/${path}`,
      1000,
    ),
  );

describe('the material of a section cap', () => {
  it('is the soil an outdoor finish, so the sky lights its cap', () => {
    expect(outdoorFinish(finishes.get(CAP_FINISH.soil))).toBe(true);
  });

  it('follows the sky of its finish and intensity, whether it was made before or after they arrived', () => {
    const materials = make();
    const source = materials.material(CAP_FINISH.soil);
    const early = capMaterial(source);
    const sky = new Texture();
    materials.setOutdoorMap(sky);
    materials.setOutdoorIntensity(0.4);
    const late = capMaterial(source);
    for (const cap of [early, late]) {
      syncCap(source, cap);
      expect(cap.envMap).toBe(sky);
      expect(cap.envMapIntensity).toBe(0.4);
    }
    const next = new Texture();
    materials.setOutdoorMap(next);
    materials.setOutdoorIntensity(0);
    for (const cap of [early, late]) {
      syncCap(source, cap);
      expect(cap.envMap).toBe(next);
      expect(cap.envMapIntensity).toBe(0);
    }
  });

  it('takes the maps of its finish as they land, and draws both sides inside the stencil of the cut', () => {
    const materials = make();
    const source = materials.material(CAP_FINISH.soil);
    const cap = capMaterial(source);
    const color = new Texture();
    source.map = color;
    syncCap(source, cap);
    expect(cap.map).toBe(color);
    expect(cap.normalMap).toBe(source.normalMap);
    expect(cap.roughnessMap).toBe(source.roughnessMap);
    expect(cap.clippingPlanes).toBeNull();
    expect(cap.stencilWrite).toBe(true);
    expect(source.stencilWrite).toBe(false);
  });
});
