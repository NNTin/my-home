import { homePtz } from '@my-home/shared';
import type { ResolvedFurniture } from '../catalog/furniture';
import type { PlacedCamera } from '../cameras/ptz-store';

const cameras = new WeakMap<ResolvedFurniture, PlacedCamera>();

export function placedCamera(type: ResolvedFurniture | undefined): PlacedCamera | undefined {
  const capability = type?.type.camera;
  if (!type || !capability) return undefined;
  let camera = cameras.get(type);
  if (!camera) {
    camera = { capability, home: homePtz(capability, type.values) };
    cameras.set(type, camera);
  }
  return camera;
}
