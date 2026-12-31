import { Raycaster, type Camera, type Object3D, type Ray } from 'three';

export function drawn(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

export function frontHit(scene: Object3D, { ray, camera }: { ray: Ray; camera: Camera }) {
  const raycaster = new Raycaster(ray.origin, ray.direction);
  raycaster.camera = camera;
  return raycaster
    .intersectObject(scene, true)
    .find((h) => 'isMesh' in h.object && drawn(h.object));
}

export function within(object: Object3D | undefined, group: Object3D): boolean {
  for (let o: Object3D | null = object ?? null; o; o = o.parent) if (o === group) return true;
  return false;
}

export function frontmost(
  scene: Object3D,
  event: { ray: Ray; camera: Camera },
  group: Object3D,
): boolean {
  return within(frontHit(scene, event)?.object, group);
}
