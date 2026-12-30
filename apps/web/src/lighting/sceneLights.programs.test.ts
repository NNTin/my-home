import * as fc from 'fast-check';
import type { Color, Light } from 'three';
import type { WebGLExtensions } from 'three/src/renderers/webgl/WebGLExtensions.js';
import { WebGLLights } from 'three/src/renderers/webgl/WebGLLights.js';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import type { Vec3 } from '../geom/types';
import { graphicsDefaults, type Graphics } from '../graphics/settings';
import type { Emitter } from './lamps';
import { rigFor } from './rig';
import {
  holds,
  lightOptions,
  lightSetFor,
  SceneLights,
  shadowDrawn,
  type LightSet,
} from './sceneLights';

const desktop = graphicsDefaults(false);
const asked = (change: Partial<Graphics>) => lightOptions({ ...desktop, ...change });

const choice = fc.record({
  lamps: fc.constantFrom(0, 2, 6, 12),
  shadowLamps: fc.integer({ min: 0, max: 4 }),
  shadows: fc.boolean(),
  sunShadowMap: fc.constantFrom(1024, 2048, 4096),
  softShadows: fc.boolean(),
  dynamicLighting: fc.boolean(),
  environmentLight: fc.boolean(),
});

const emitters: Emitter[] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
  id: `e${i}`,
  position: [i * 1.5, 2.25, 2],
  color: '#fff0dc',
  intensity: 65,
  range: 4,
}));
const frame = { emitters, focus: [3, 1.6, 2] as Vec3 };

function made(change: Partial<Graphics>) {
  const l = new SceneLights(asked(change));
  l.setRig(rigFor({ kind: 'free' }));
  return l;
}

function lightsOf(l: SceneLights): Light[] {
  const found: Light[] = [];
  l.group.traverseVisible((object) => {
    if ((object as Light).isLight) found.push(object as Light);
  });
  return found;
}

const noExtensions: WebGLExtensions = {
  has: () => false,
  init: () => undefined,
  get: () => null,
};

function programKey(l: SceneLights) {
  const three = new WebGLLights(noExtensions);
  const key = () => {
    three.setup(lightsOf(l));
    return three.state.version;
  };
  return { three, key };
}

const joined = (a: LightSet, b: LightSet): LightSet => ({
  lamps: Math.max(a.lamps, b.lamps),
  shadowLamps: Math.max(a.shadowLamps, b.shadowLamps),
  sunShadow: a.sunShadow || b.sunShadow,
});

describe('the programs the scene lights need', () => {
  it('links no new program for a light setting the lights were made for: three keeps its light state', async () => {
    await fc.assert(
      fc.property(fc.array(choice, { minLength: 1, maxLength: 8 }), (choices) => {
        const l = made({});
        const { key } = programKey(l);
        const version = key();
        const children = [...l.group.children];
        for (const change of choices) {
          expect(l.setOptions(asked(change))).toBe(false);
          l.update(frame);
          expect(key()).toBe(version);
        }
        expect(l.group.children).toHaveLength(children.length);
        expect(l.group.children.every((child, i) => child === children[i])).toBe(true);
      }),
      propertyConfig(),
    );
  });

  it('makes more lights only for a setting beyond its set, after the ones it has, and shows each setting', async () => {
    await fc.assert(
      fc.property(choice, fc.array(choice, { maxLength: 8 }), (first, later) => {
        const l = made(first);
        const { key } = programKey(l);
        let version = key();
        let set = lightSetFor(asked(first));
        expect(l.lightSet).toEqual(set);
        for (const change of later) {
          const options = asked(change);
          const before = [...l.lamps];
          const grew = l.setOptions(options);
          expect(grew).toBe(!holds(set, lightSetFor(options)));
          set = joined(set, lightSetFor(options));
          expect(l.lightSet).toEqual(set);
          const lit = l.update(frame).lit;
          const now = key();
          expect(now !== version).toBe(grew);
          version = now;
          expect(before.every((lamp, i) => l.lamps[i] === lamp)).toBe(true);
          expect(l.lamps).toHaveLength(set.lamps);
          expect(l.lamps.map((lamp) => lamp.castShadow)).toEqual(
            l.lamps.map((_, i) => i < set.shadowLamps),
          );
          expect(l.sun.castShadow).toBe(set.sunShadow);
          expect(l.lamps.map(shadowDrawn)).toEqual(l.lamps.map((_, i) => i < options.shadowLamps));
          expect(shadowDrawn(l.sun)).toBe(options.shadows);
          expect(lit).toBeLessThanOrEqual(options.lamps);
          expect(l.lamps.slice(options.lamps).every((lamp) => lamp.intensity === 0)).toBe(true);
        }
      }),
      propertyConfig(),
    );
  });

  it("keeps pool light i three's point light i, the casters first, also after the pool grew", () => {
    const l = made({ lamps: 2 });
    expect(l.setOptions(asked({}))).toBe(true);
    l.lamps.forEach((lamp, i) => (lamp.intensity = i + 1));
    l.setOptions(asked({ shadowLamps: 2 }));
    const { three, key } = programKey(l);
    key();
    const point = three.state.point as { color: Color }[];
    expect(point.map((uniforms) => uniforms.color.r)).toEqual(l.lamps.map((_, i) => i + 1));
    const shadows = three.state.pointShadow as { shadowIntensity: number }[];
    expect(shadows.map((uniforms) => uniforms.shadowIntensity)).toEqual([1, 1, 0, 0]);
  });
});
