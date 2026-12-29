import type { Camera, DirectionalLight, PointLight, Scene, ShadowMapType } from 'three';
import { WebGLShadowMap } from 'three/src/renderers/webgl/WebGLShadowMap.js';

export type ShadowCaster = DirectionalLight | PointLight;

export interface ShadowPass {
  type: ShadowMapType;
  enabled: boolean;
  render(lights: ShadowCaster[], scene: Scene, camera: Camera): void;
}

const noop = (): void => undefined;

const emptySceneRenderer = {
  getRenderTarget: () => null,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  setRenderTarget: noop,
  clear: noop,
  renderBufferDirect: noop,
  localClippingEnabled: false,
  properties: { get: () => ({}) },
  state: {
    setBlending: noop,
    setScissorTest: noop,
    viewport: noop,
    buffers: {
      color: { setClear: noop },
      depth: { setTest: noop, getReversed: () => false },
    },
  },
};

type ShadowPassClass = new (
  renderer: typeof emptySceneRenderer,
  objects: object,
  capabilities: { maxTextureSize: number },
) => ShadowPass;

const isShadowPassClass = (value: unknown): value is ShadowPassClass => typeof value === 'function';

export function shadowPass(): ShadowPass {
  const made: unknown = WebGLShadowMap;
  if (!isShadowPassClass(made)) throw new Error('three no longer exports WebGLShadowMap');
  const pass = new made(emptySceneRenderer, {}, { maxTextureSize: 16384 });
  pass.enabled = true;
  return pass;
}
