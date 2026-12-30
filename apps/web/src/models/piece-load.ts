import type { PieceModelId } from '@my-home/shared';
import {
  MeshLambertMaterial,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { modelLoaded } from '../actors/report';
import { modelRow, modelUrl, type ModelRow } from './assets';

export interface LoadedPiece {
  row: ModelRow;
  scene: Object3D;
  materials: readonly Material[];
}

const loading = new Map<PieceModelId, Promise<LoadedPiece>>();

export function flatMaterials(scene: Object3D): Material[] {
  const made = new Map<Material, MeshLambertMaterial>();
  scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const authored = mesh.material as MeshStandardMaterial;
    let flat = made.get(authored);
    if (!flat) {
      flat = new MeshLambertMaterial({
        name: authored.name,
        color: authored.color,
        emissive: authored.emissive,
      });
      made.set(authored, flat);
    }
    mesh.material = flat;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
  for (const authored of made.keys()) authored.dispose();
  return [...made.values()];
}

async function load(id: PieceModelId): Promise<LoadedPiece> {
  const row = modelRow(id);
  const url = modelUrl(id);
  if (!row || !url) throw new Error(`no model ${id}`);
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  const fetched = performance.now();
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '');
  const materials = flatMaterials(gltf.scene);
  modelLoaded({
    id,
    bytes: bytes.byteLength,
    fetchMs: fetched - started,
    parseMs: performance.now() - fetched,
    triangles: row.poses.rest?.triangles ?? 0,
  });
  return { row, scene: gltf.scene, materials };
}

async function loadOnce(id: PieceModelId): Promise<LoadedPiece> {
  try {
    return await load(id);
  } catch (error) {
    loading.delete(id);
    throw error;
  }
}

export function loadPieceModel(id: PieceModelId): Promise<LoadedPiece> {
  let wanted = loading.get(id);
  if (!wanted) {
    wanted = loadOnce(id);
    loading.set(id, wanted);
  }
  return wanted;
}

export function forgetPieceModels(): void {
  loading.clear();
}
