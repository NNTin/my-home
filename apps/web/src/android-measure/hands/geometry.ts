import { Box3, Matrix4, Plane, Ray, Vector3, Vector4 } from 'three';

export function viewRay(
  u: number,
  v: number,
  projection: ArrayLike<number>,
  transform: ArrayLike<number>,
): Ray {
  const inverse = new Matrix4().fromArray(Array.from(projection)).invert();
  const near = new Vector4(2 * u - 1, 1 - 2 * v, -1, 1).applyMatrix4(inverse);
  const pose = new Matrix4().fromArray(Array.from(transform));
  const origin = new Vector3().setFromMatrixPosition(pose);
  const direction = new Vector3(near.x / near.w, near.y / near.w, near.z / near.w)
    .normalize()
    .transformDirection(pose);
  return new Ray(origin, direction);
}

export interface Grabbable {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly half: number;
}

export function pick(ray: Ray, items: readonly Grabbable[]): number | null {
  let nearest: { id: number; distance: number } | null = null;
  const hit = new Vector3();
  for (const item of items) {
    const box = new Box3(
      new Vector3(item.x - item.half, item.y - item.half, item.z - item.half),
      new Vector3(item.x + item.half, item.y + item.half, item.z + item.half),
    );
    if (!ray.intersectBox(box, hit)) continue;
    const distance = hit.distanceTo(ray.origin);
    if (!nearest || distance < nearest.distance) nearest = { id: item.id, distance };
  }
  return nearest?.id ?? null;
}

export function onFloor(ray: Ray, floorY: number): Vector3 | null {
  if (ray.direction.y >= -1e-6) return null;
  return ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -floorY), new Vector3());
}

export const pointAt = (ray: Ray, distance: number) => ray.at(distance, new Vector3());
