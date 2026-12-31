import { finishes } from '@my-home/shared';
import { CubeTexture, type Material, type MeshStandardMaterial } from 'three';
import type { FinishMaterials } from '../finishes/materials';
import { CAP_FINISH, capMaterial, sectionCounters } from '../finishes/sectionMaterials';
import { PROBE_SIZE } from '../lighting/environment';
import { ShProjection } from '../lighting/shProjection';
import { batchMaterial } from './batches';
import { cameraInset } from './cameraInset';
import { COLLISION_COLOR, SELECTION_COLOR } from './PartsMesh';
import type { LaterSources } from './shaderWarmUp';

const caps = new WeakMap<MeshStandardMaterial, MeshStandardMaterial>();

function capOf(source: MeshStandardMaterial): MeshStandardMaterial {
  let cap = caps.get(source);
  if (!cap) {
    cap = capMaterial(source);
    caps.set(source, cap);
  }
  return cap;
}

const GLOWS = [
  { color: SELECTION_COLOR, intensity: 0.4 },
  { color: COLLISION_COLOR, intensity: 0.55 },
];

let projection: ShProjection | undefined;

export function laterSources(set: FinishMaterials): LaterSources {
  const ids = () => finishes.finishes.map(({ id }) => id);
  return {
    section: (): Material[] => [
      sectionCounters().back,
      sectionCounters().front,
      ...Object.values(CAP_FINISH).map((id) => capOf(set.material(id))),
    ],
    highlights: () =>
      GLOWS.flatMap((glow) => [
        batchMaterial(undefined, glow),
        ...ids().map((id) => set.material(id, undefined, glow)),
      ]),
    finishes: () => [batchMaterial(undefined), ...ids().map((id) => set.material(id))],
    inset: () => [{ object: cameraInset.copy, camera: cameraInset.camera }],
    probe: () => {
      projection ??= new ShProjection(new CubeTexture(), PROBE_SIZE / 2);
      return [{ object: projection.scene, camera: projection.camera }];
    },
  };
}
