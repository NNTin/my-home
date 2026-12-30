import * as fc from 'fast-check';
import { BasicShadowMap, PCFShadowMap, PerspectiveCamera, Scene, type ShadowMapType } from 'three';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { graphicsDefaults } from '../graphics/settings';
import { type ShadowCaster as Caster, type ShadowPass, shadowPass } from '../test/shadowPass';
import { dropShadowMap, lightOptions, SceneLights } from './sceneLights';

function scene() {
  const lights = new SceneLights(lightOptions(graphicsDefaults(false)));
  const casters: Caster[] = [lights.sun, ...lights.shadowCasters];
  const root = new Scene();
  root.add(lights.group);
  root.updateMatrixWorld();
  return { lights, casters, root, camera: new PerspectiveCamera() };
}

const madeFor = (light: Caster): ShadowMapType | 'none' => {
  const depth = light.shadow.map?.depthTexture;
  if (!depth) return 'none';
  return depth.compareFunction === null ? BasicShadowMap : PCFShadowMap;
};

const sampledWrongly = (casters: Caster[], type: ShadowMapType) =>
  casters.filter((light) => ![type, 'none'].includes(madeFor(light)));

function drawAll(pass: ShadowPass, { casters, root, camera }: ReturnType<typeof scene>) {
  for (const light of casters) light.shadow.needsUpdate = true;
  pass.render(casters, root, camera);
}

describe('the shadow maps after the shadow type changes', () => {
  it('stay of the old kind for every light three does not draw again: the cause of a frame that draws nothing', () => {
    const pass = shadowPass();
    const view = scene();
    drawAll(pass, view);
    expect(view.casters.map(madeFor)).toEqual(view.casters.map(() => PCFShadowMap));
    pass.type = BasicShadowMap;
    view.lights.sun.shadow.needsUpdate = true;
    pass.render(view.casters, view.root, view.camera);
    expect(madeFor(view.lights.sun)).toBe(BasicShadowMap);
    expect(sampledWrongly(view.casters, BasicShadowMap)).toEqual(view.lights.shadowCasters);
  });

  it('stay of the old kind after a warm-up that draws one light a pass', () => {
    const pass = shadowPass();
    const view = scene();
    drawAll(pass, view);
    pass.type = BasicShadowMap;
    for (const light of view.casters) {
      light.shadow.needsUpdate = true;
      pass.render([light], view.root, view.camera);
    }
    expect(sampledWrongly(view.casters, BasicShadowMap)).toHaveLength(view.casters.length - 1);
  });

  it('are dropped for every light once the lights see the new type, so three makes each of the new kind', () => {
    const pass = shadowPass();
    const view = scene();
    expect(view.lights.matchShadowType(PCFShadowMap)).toBe(false);
    drawAll(pass, view);
    expect(view.lights.matchShadowType(PCFShadowMap)).toBe(false);
    pass.type = BasicShadowMap;
    expect(view.lights.matchShadowType(BasicShadowMap)).toBe(true);
    expect(view.casters.map(madeFor)).toEqual(view.casters.map(() => 'none'));
    expect(view.casters.every((light) => light.shadow.needsUpdate)).toBe(true);
    pass.render(view.casters, view.root, view.camera);
    expect(view.casters.map(madeFor)).toEqual(view.casters.map(() => BasicShadowMap));
  });

  it('never leave a light with a map of another kind than its shaders sample, whatever is switched and drawn', async () => {
    const step = fc.record({
      contact: fc.boolean(),
      drawn: fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
      oneByOne: fc.boolean(),
    });
    await fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 8 }), (steps) => {
        const pass = shadowPass();
        const view = scene();
        drawAll(pass, view);
        for (const { contact, drawn, oneByOne } of steps) {
          pass.type = contact ? BasicShadowMap : PCFShadowMap;
          view.lights.matchShadowType(pass.type);
          view.casters.forEach((light, i) => {
            if (drawn[i]) light.shadow.needsUpdate = true;
          });
          if (oneByOne)
            for (const light of view.casters) pass.render([light], view.root, view.camera);
          else pass.render(view.casters, view.root, view.camera);
          expect(sampledWrongly(view.casters, pass.type)).toEqual([]);
        }
      }),
      propertyConfig(),
    );
  });

  it('leave a light without a map as it is', () => {
    const { lights } = scene();
    expect(dropShadowMap(lights.sun.shadow)).toBe(false);
    expect(lights.sun.shadow.map).toBeNull();
  });
});
