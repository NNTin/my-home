import { CUT_FINISH, TERRAIN_FINISH } from '@my-home/shared';
import {
  AlwaysStencilFunc,
  BackSide,
  DecrementWrapStencilOp,
  DoubleSide,
  FrontSide,
  IncrementWrapStencilOp,
  KeepStencilOp,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  ZeroStencilOp,
  type Material,
  type MeshStandardMaterial,
  type Side,
} from 'three';
import { SECTION_PLANES } from './planes';
import { shareSurface } from './surface';

export type CapKind = 'soil' | 'dark';
export const CAP_FINISH: Record<CapKind, string> = {
  soil: TERRAIN_FINISH.finish,
  dark: CUT_FINISH.finish,
};

export function capMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
  const material = source.clone();
  shareSurface(source, material);
  material.side = DoubleSide;
  material.clippingPlanes = null;
  material.stencilWrite = true;
  material.stencilFunc = NotEqualStencilFunc;
  material.stencilRef = 0;
  material.stencilFail = KeepStencilOp;
  material.stencilZFail = ZeroStencilOp;
  material.stencilZPass = ZeroStencilOp;
  return material;
}

export function syncCap(from: MeshStandardMaterial, to: MeshStandardMaterial): void {
  to.map = from.map;
  to.normalMap = from.normalMap;
  to.roughnessMap = from.roughnessMap;
  to.envMap = from.envMap;
  to.envMapIntensity = from.envMapIntensity;
}

const counting = (side: Side) =>
  new MeshBasicMaterial({
    side,
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    stencilWrite: true,
    stencilFunc: AlwaysStencilFunc,
    stencilFail: side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp,
    stencilZFail: side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp,
    stencilZPass: side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp,
    clippingPlanes: SECTION_PLANES,
  });

let countingMaterials: { back: Material; front: Material } | undefined;

export const sectionCounters = (): { back: Material; front: Material } =>
  (countingMaterials ??= { back: counting(BackSide), front: counting(FrontSide) });
