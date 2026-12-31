import { Layers, type BufferGeometry, type Object3D } from 'three';

export const SHADOW_PROXY_LAYER = 1;

export const SHADOW_PROXY_LAYERS = new Layers();
SHADOW_PROXY_LAYERS.set(SHADOW_PROXY_LAYER);

export function castShadowCameras(light: { shadow: { camera: { layers: Layers } } }): void {
  light.shadow.camera.layers.enable(SHADOW_PROXY_LAYER);
}

type ShadowHook = Object3D['onBeforeShadow'];

const SHADOW_COUNT = 'shadowCount';

const prefixOf = (geometry: BufferGeometry): number | undefined => {
  const count: unknown = geometry.userData[SHADOW_COUNT];
  return typeof count === 'number' ? count : undefined;
};

export function shadowRange(geometry: BufferGeometry, drawingShadow: boolean): void {
  const count = prefixOf(geometry);
  if (count !== undefined) geometry.setDrawRange(0, drawingShadow ? count : Infinity);
}

const castingPrefix: ShadowHook = (_renderer, _object, _camera, _shadowCamera, geometry) => {
  shadowRange(geometry, true);
};

const wholeRange: ShadowHook = (_renderer, _object, _camera, _shadowCamera, geometry) => {
  shadowRange(geometry, false);
};

export function castsPrefix(geometry: BufferGeometry, count: number): void {
  geometry.userData[SHADOW_COUNT] = count;
}

export const prefixHooks = { onBeforeShadow: castingPrefix, onAfterShadow: wholeRange } as const;
