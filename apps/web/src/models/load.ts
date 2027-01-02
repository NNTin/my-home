import type { DeviceClass } from '@my-home/shared';
import {
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import {
  GLTFLoader,
  type GLTFLoaderPlugin,
  type GLTFParser,
} from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelLoaded } from '../actors/report';
import { modelRow, modelUrl, type ActorModelId } from './assets';
import { setFarDetail } from '../graphics/farDetail';
import { litAsInterior } from '../graphics/interiorLit';
import { POSE_PREFIX, type LoadedModel } from './instance';

export const FAR_PREFIX = 'far_';

export const PHONE_COAT = 1024;

const loading = new Map<string, Promise<LoadedModel>>();

const shrinks = (device: DeviceClass, width = Infinity) => device === 'phone' && width > PHONE_COAT;

async function decodeCoat(blob: Blob, device: DeviceClass, width?: number) {
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
    ...(shrinks(device, width)
      ? { resizeWidth: PHONE_COAT, resizeHeight: PHONE_COAT, resizeQuality: 'high' as const }
      : {}),
  });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

async function loadCoat(url: string, device: DeviceClass, width?: number) {
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const texture = await decodeCoat(await response.blob(), device, width);
  return { texture, fetchMs: performance.now() - started };
}

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const at = (list: unknown, index: number): unknown =>
  Array.isArray(list) ? list[index] : undefined;
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const embeddedCoat =
  (device: DeviceClass, width?: number) =>
  (parser: Pick<GLTFParser, 'json' | 'getDependency'>): GLTFLoaderPlugin => ({
    name: 'EXT_texture_webp',
    loadTexture(index) {
      const json: unknown = parser.json;
      const def = at(field(json, 'textures'), index);
      const source = field(field(field(def, 'extensions'), 'EXT_texture_webp'), 'source');
      const chosen = source ?? field(def, 'source');
      const image = typeof chosen === 'number' ? at(field(json, 'images'), chosen) : undefined;
      const view = field(image, 'bufferView');
      if (typeof view !== 'number') return null;
      const decoded = async () => {
        const bytes: unknown = await parser.getDependency('bufferView', view);
        if (!(bytes instanceof ArrayBuffer)) throw new Error(`no buffer view ${view}`);
        const type = text(field(image, 'mimeType')) ?? 'image/webp';
        const texture = await decodeCoat(new Blob([bytes], { type }), device, width);
        texture.name = text(field(image, 'name')) ?? '';
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        return texture;
      };
      return decoded();
    },
  });

export function foldFarMeshes(scene: Object3D): void {
  const lights: Mesh[] = [];
  scene.traverse((object) => {
    if ((object as Mesh).isMesh && object.name.startsWith(FAR_PREFIX)) lights.push(object as Mesh);
  });
  for (const light of lights) {
    const pose = scene.getObjectByName(POSE_PREFIX + light.name.slice(FAR_PREFIX.length)) as
      Mesh | undefined;
    const index = light.geometry.index;
    const { farError } = light.userData as { farError?: number };
    light.removeFromParent();
    for (const made of [light.material].flat()) made.dispose();
    if (!pose?.isMesh || !index || farError === undefined) continue;
    setFarDetail(pose.geometry, { index, error: farError, triangles: index.count / 3 });
  }
}

async function load(id: ActorModelId, device: DeviceClass): Promise<LoadedModel> {
  const row = modelRow(id);
  const url = modelUrl(id);
  if (!row || !url) throw new Error(`no model ${id}`);
  const triangles = Math.max(0, ...Object.values(row.poses).map((pose) => pose.triangles));
  if (row.base) {
    const [rig, { texture, fetchMs }] = await Promise.all([
      loadModel(row.base, device),
      loadCoat(url, device, row.texture?.width),
    ]);
    const material = litAsInterior(new MeshLambertMaterial({ name: id, map: texture }));
    modelLoaded({ id, bytes: row.bytes, fetchMs, parseMs: 0, triangles });
    return { ...rig, row, material, texture };
  }
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  const fetched = performance.now();
  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .register(embeddedCoat(device, row.texture?.width))
    .parseAsync(bytes, '');
  foldFarMeshes(gltf.scene);
  const meshes: Mesh[] = [];
  gltf.scene.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh) meshes.push(mesh);
  });
  const [first] = meshes;
  if (!first) throw new Error(`${id} has no mesh`);
  const authored = (
    Array.isArray(first.material) ? first.material[0] : first.material
  ) as MeshStandardMaterial;
  const texture = authored.map ?? undefined;
  const material = litAsInterior(new MeshLambertMaterial({ name: id, map: texture ?? null }));
  for (const mesh of meshes) {
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    for (const made of [mesh.material].flat()) if (made !== material) made.dispose();
    mesh.material = material;
  }
  modelLoaded({
    id,
    bytes: bytes.byteLength,
    fetchMs: fetched - started,
    parseMs: performance.now() - fetched,
    triangles,
  });
  return { row, scene: gltf.scene, clips: gltf.animations, material, texture };
}

export function loadModel(id: ActorModelId, device: DeviceClass): Promise<LoadedModel> {
  const key = `${id} ${device}`;
  let wanted = loading.get(key);
  if (!wanted) {
    wanted = load(id, device);
    loading.set(key, wanted);
  }
  return wanted;
}

export function forgetModels(): void {
  loading.clear();
}
