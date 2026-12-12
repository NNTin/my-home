import type { ModelId } from '@my-home/shared';
import type { Material, Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelLoaded } from '../actors/report';
import { modelRow, modelUrl } from './assets';
import type { LoadedModel } from './instance';

const loading = new Map<ModelId, Promise<LoadedModel>>();

async function load(id: ModelId): Promise<LoadedModel> {
  const row = modelRow(id);
  const url = modelUrl(id);
  if (!row || !url) throw new Error(`no model ${id}`);
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  const fetched = performance.now();
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '');
  let material: Material | undefined;
  gltf.scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    material ??= Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  });
  if (!material) throw new Error(`${id} has no mesh`);
  modelLoaded({
    id,
    bytes: bytes.byteLength,
    fetchMs: fetched - started,
    parseMs: performance.now() - fetched,
    triangles: Math.max(0, ...Object.values(row.poses).map((pose) => pose.triangles)),
  });
  return { row, scene: gltf.scene, clips: gltf.animations, material };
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
