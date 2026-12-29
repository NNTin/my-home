import type { DeviceClass, ModelId } from '@my-home/shared';
import {
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import {
  GLTFLoader,
  type GLTFLoaderPlugin,
  type GLTFParser,
} from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelLoaded } from '../actors/report';
import { modelRow, modelUrl } from './assets';
import type { LoadedModel } from './instance';

export const PHONE_COAT = 1024;

const loading = new Map<string, Promise<LoadedModel>>();

async function decodeCoat(blob: Blob, device: DeviceClass) {
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
    ...(device === 'phone'
      ? { resizeWidth: PHONE_COAT, resizeHeight: PHONE_COAT, resizeQuality: 'high' as const }
      : {}),
  });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

async function loadCoat(url: string, device: DeviceClass) {
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const texture = await decodeCoat(await response.blob(), device);
  return { texture, fetchMs: performance.now() - started };
}

interface EmbeddedImages {
  textures: { source?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
  images: { bufferView?: number; mimeType?: string; name?: string }[];
}

export const embeddedCoat =
  (device: DeviceClass) =>
  (parser: Pick<GLTFParser, 'json' | 'getDependency'>): GLTFLoaderPlugin => ({
    name: 'EXT_texture_webp',
    loadTexture(index) {
      const json: EmbeddedImages = parser.json;
      const def = json.textures[index];
      const image = json.images[def?.extensions?.EXT_texture_webp?.source ?? def?.source ?? -1];
      if (image?.bufferView === undefined) return null;
      const view = image.bufferView;
      const decoded = async () => {
        const bytes: ArrayBuffer = await parser.getDependency('bufferView', view);
        const texture = await decodeCoat(
          new Blob([bytes], { type: image.mimeType ?? 'image/webp' }),
          device,
        );
        texture.name = image.name ?? '';
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        return texture;
      };
      return decoded();
    },
  });

async function load(id: ModelId, device: DeviceClass): Promise<LoadedModel> {
  const row = modelRow(id);
  const url = modelUrl(id);
  if (!row || !url) throw new Error(`no model ${id}`);
  const triangles = Math.max(0, ...Object.values(row.poses).map((pose) => pose.triangles));
  if (row.base) {
    const [rig, { texture, fetchMs }] = await Promise.all([
      loadModel(row.base, device),
      loadCoat(url, device),
    ]);
    const material = new MeshLambertMaterial({ name: id, map: texture });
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
    .register(embeddedCoat(device))
    .parseAsync(bytes, '');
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
  const material = new MeshLambertMaterial({ name: id, map: texture ?? null });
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

export function loadModel(id: ModelId, device: DeviceClass): Promise<LoadedModel> {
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
