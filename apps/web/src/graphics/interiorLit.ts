import type { Material } from 'three';

const INTERIOR_LIT = 'interiorLit';

export function litAsInterior<M extends Material>(material: M): M {
  material.userData[INTERIOR_LIT] = true;
  return material;
}

export const isLitAsInterior = (material: Material): boolean =>
  material.userData[INTERIOR_LIT] === true;
