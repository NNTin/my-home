import { Raycaster, type Camera, type Object3D, type Ray } from 'three';

export function drawn(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

export function frontmost(
  scene: Object3D,
  { ray, camera }: { ray: Ray; camera: Camera },
  group: Object3D,
): boolean {
  const raycaster = new Raycaster(ray.origin, ray.direction);
  raycaster.camera = camera;
  const hit = raycaster
    .intersectObject(scene, true)
    .find((h) => 'isMesh' in h.object && drawn(h.object));
  for (let o: Object3D | null = hit?.object ?? null; o; o = o.parent) if (o === group) return true;
  return false;
}
