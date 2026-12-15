import { createRoot, extend, type ConstructorRepresentation } from '@react-three/fiber';
import * as THREE from 'three';

const isClass = (entry: [string, unknown]): entry is [string, ConstructorRepresentation] =>
  typeof entry[1] === 'function';

export function arRoot(canvas: HTMLCanvasElement) {
  extend(Object.fromEntries(Object.entries(THREE).filter(isClass)));
  return createRoot(canvas);
}
