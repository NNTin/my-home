import type { ModelId } from '@my-home/shared';
import {
  MeshLambertMaterial,
  SRGBColorSpace,
  Texture,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelLoaded } from '../actors/report';
import { modelRow, modelUrl } from './assets';
import type { LoadedModel } from './instance';

const loading = new Map<ModelId, Promise<LoadedModel>>();

async function loadCoat(url: string) {
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return { texture, fetchMs: performance.now() - started };
}

async function load(id: ModelId): Promise<LoadedModel> {
  const row = modelRow(id);
  const url = modelUrl(id);
  if (!row || !url) throw new Error(`no model ${id}`);
  const triangles = Math.max(0, ...Object.values(row.poses).map((pose) => pose.triangles));
  if (row.base) {
    const [rig, { texture, fetchMs }] = await Promise.all([loadModel(row.base), loadCoat(url)]);
    const material = new MeshLambertMaterial({ name: id, map: texture });
    modelLoaded({ id, bytes: row.bytes, fetchMs, parseMs: 0, triangles });
    return { ...rig, row, material, texture };
  }
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  const fetched = performance.now();
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '');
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

export function loadModel(id: ModelId): Promise<LoadedModel> {
  let wanted = loading.get(id);
  if (!wanted) {
    wanted = load(id);
    loading.set(id, wanted);
  }
  return wanted;
}

export function forgetModels(): void {
  loading.clear();
}
