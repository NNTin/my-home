import {
  MeshLambertMaterial,
  MeshStandardMaterial,
  ShaderLib,
  Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import { litAsInterior } from '../graphics/interiorLit';
import { interiorScales, type InteriorBox } from '../lighting/interiorAmbient';
import { bakeBox, sampleVolume, type BakeBox, type BakeLamp } from '../lighting/lampBake';
import { rigFor } from '../lighting/rig';
import { bakeUniforms, roomCubeUniforms } from './bakedSurface';
import { bakeLampLight, interiorUniforms, probeUniforms } from './surface';

type Shader = Pick<
  WebGLProgramParametersWithUniforms,
  'uniforms' | 'vertexShader' | 'fragmentShader'
>;

function compiled(material: MeshLambertMaterial | MeshStandardMaterial): Shader {
  const lib = material instanceof MeshLambertMaterial ? ShaderLib.lambert : ShaderLib.physical;
  const shader: Shader = {
    uniforms: {},
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  };
  Reflect.apply(material.onBeforeCompile, material, [shader]);
  return shader;
}

const diffuse = ({ fragmentShader }: Shader) =>
  fragmentShader
    .split('#include <lights_fragment_maps>')[1]
    ?.split('#include <lights_fragment_end>')[0];

const actor = (name: string) =>
  litAsInterior(new MeshLambertMaterial({ name, map: new Texture() }));

const LIT: BakeBox = { id: 'lit', min: [0, 0, 0], max: [3.9, 2.5, 4] };
const DARK: BakeBox = { id: 'dark', min: [4.1, 0, 0], max: [8, 2.5, 4] };
const LAMP: BakeLamp = {
  id: 'lamp',
  position: [2, 2.25, 2],
  color: [1, 0.8, 0.6],
  intensity: 65,
  range: 10,
  bounds: [{ low: LIT.min, high: LIT.max }],
};
const CHEST: Record<string, Vec3> = { lit: [2.6, 1.2, 2], dark: [6.6, 1.2, 2] };
const FACING: Vec3 = [-1, 0, 0];
const total = ([r, g, b]: Vec3) => r + g + b;

afterEach(() => {
  bakeLampLight(false);
});

describe('the actors’ material', () => {
  it('runs the surfaces’ own diffuse light of the room, so an actor is lit as a surface at its point', () => {
    const ada = compiled(actor('person.ada'));
    const floor = compiled(new MeshStandardMaterial());
    expect(diffuse(ada)).toBeDefined();
    expect(diffuse(ada)).toBe(diffuse(floor));
    for (const code of ['interiorRoomAt()', 'interiorScale[', 'probeIrradianceAt(']) {
      expect(ada.fragmentShader, code).toContain(code);
    }
  });

  it('reads the very uniforms the surfaces read: the room boxes, their scales, the bake and the probe', () => {
    const { uniforms } = compiled(actor('animal.cat.chili'));
    for (const [name, uniform] of Object.entries({
      ...interiorUniforms,
      ...bakeUniforms,
      ...probeUniforms,
      ...roomCubeUniforms,
    })) {
      expect(uniforms[name], name).toBe(uniform);
    }
  });

  it('leaves a Lambert material that is not an actor’s as three draws it', () => {
    const placed = new MeshLambertMaterial();
    const shader = compiled(placed);
    expect(shader.fragmentShader).toBe(ShaderLib.lambert.fragmentShader);
    expect(placed.customProgramCacheKey()).not.toContain('|interior');
  });

  it('gives every actor one program key, a faded clone too, and the baked lamps their own', () => {
    const ada = actor('person.ada');
    const cat = actor('animal.cat.pepper');
    const faded = ada.clone();
    faded.transparent = true;
    expect(ada.customProgramCacheKey()).toMatch(/\|interior$/);
    expect(cat.customProgramCacheKey()).toBe(ada.customProgramCacheKey());
    expect(faded.customProgramCacheKey()).toBe(ada.customProgramCacheKey());
    compiled(ada);
    const version = ada.version;
    expect(bakeLampLight(true)).toBe(true);
    expect(ada.customProgramCacheKey()).toMatch(/\|interior\|baked$/);
    expect(ada.version).toBeGreaterThan(version);
  });

  it('is lit more in a room with a lit lamp than in a dark one, by its bake and its night ambient', () => {
    const boxes: InteriorBox[] = [LIT, DARK];
    const scales = interiorScales(boxes, {
      rig: rigFor({ kind: 'free' }),
      ambient: 'readable',
      lit: new Set(['lit']),
      fill: 1,
    });
    const [lit = 0, dark = 0] = scales;
    expect(dark).toBeGreaterThan(0);
    expect(lit).toBe(dark * 2);
    const bakes = [LIT, DARK].map((box) => ({ box, bake: bakeBox(box, [LAMP]) }));
    const [inLit = 0, inDark = 0] = bakes.map(({ box, bake }) =>
      total(sampleVolume(bake, box, CHEST[box.id] ?? [0, 0, 0], FACING)),
    );
    expect(inLit).toBeGreaterThan(0);
    expect(inDark).toBe(0);
  });
});
