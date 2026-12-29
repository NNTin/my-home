import { Mesh, OrthographicCamera, ShaderMaterial, Vector2, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { FxaaPass } from './fxaa';

type Renderer = Parameters<FxaaPass['draw']>[0];
type Bound = Parameters<Renderer['setRenderTarget']>[0];

function rig() {
  const steps: { into: Bound; object: Object3D; compiled: boolean }[] = [];
  let into: Bound = null;
  const fake: Partial<Renderer> = {
    setRenderTarget: (target) => void (into = target),
    render: (object: Object3D) => void steps.push({ into, object, compiled: false }),
    compileAsync: (object: Object3D) => {
      steps.push({ into, object, compiled: true });
      return Promise.resolve(object);
    },
  };
  const output = new Mesh(undefined, new ShaderMaterial());
  return { renderer: fake as Renderer, steps, output, camera: new OrthographicCamera() };
}

describe('FxaaPass', () => {
  it('draws the output into its target, then FXAA of that target onto the canvas', () => {
    const { renderer, steps, output, camera } = rig();
    const pass = new FxaaPass();
    pass.draw(renderer, output, camera, { width: 64, height: 32 });
    const resolved = pass.target({ width: 64, height: 32 });
    expect(steps).toEqual([
      { into: resolved, object: output, compiled: false },
      { into: null, object: pass.quad, compiled: false },
    ]);
    const uniforms = (pass.quad.material as ShaderMaterial).uniforms;
    expect(uniforms.tDiffuse?.value).toBe(resolved.texture);
    expect(uniforms.resolution?.value).toEqual(new Vector2(1 / 64, 1 / 32));
    pass.dispose();
  });

  it('keeps one target and resizes it to the drawing size', () => {
    const { renderer, output, camera } = rig();
    const pass = new FxaaPass();
    const first = pass.target({ width: 64, height: 32 });
    pass.draw(renderer, output, camera, { width: 128, height: 48 });
    expect(pass.target({ width: 128, height: 48 })).toBe(first);
    expect([first.width, first.height]).toEqual([128, 48]);
    const uniforms = (pass.quad.material as ShaderMaterial).uniforms;
    expect(uniforms.resolution?.value).toEqual(new Vector2(1 / 128, 1 / 48));
    pass.dispose();
  });

  it('compiles the output into its target and FXAA onto the canvas', async () => {
    const { renderer, steps, output, camera } = rig();
    const pass = new FxaaPass();
    const ready = pass.compile(renderer, output, camera, { width: 64, height: 32 });
    await Promise.all(ready);
    const resolved = pass.target({ width: 64, height: 32 });
    expect(ready).toHaveLength(2);
    expect(steps).toEqual([
      { into: resolved, object: output, compiled: true },
      { into: null, object: pass.quad, compiled: true },
    ]);
    pass.dispose();
  });
});
