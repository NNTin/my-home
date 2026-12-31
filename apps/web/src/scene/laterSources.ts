import { finishes } from '@my-home/shared';
import type { Material, MeshStandardMaterial } from 'three';
import type { FinishMaterials } from '../finishes/materials';
import { CAP_FINISH, capMaterial, sectionCounters } from '../finishes/sectionMaterials';
import { batchMaterial } from './batches';
import { cameraInset } from './cameraInset';
import type { Environments } from './frameGraphics';
import { COLLISION_GLOW, SELECTION_GLOW } from './PartsMesh';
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

const GLOWS = [SELECTION_GLOW, COLLISION_GLOW];

export function laterSources(set: FinishMaterials, environments: Environments): LaterSources {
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
    inset: () => cameraInset.compilables(),
    probe: () => environments.compilables(),
  };
}
