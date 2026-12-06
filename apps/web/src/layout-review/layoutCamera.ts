import type { Vec3 } from '../geom/types';

export interface LayoutCamera {
  position: Vec3;
  target: Vec3;
  zoom: number;
}

export function sharedLayoutCamera(initial: LayoutCamera) {
  let pose = initial;
  const viewers = new Set<(pose: LayoutCamera) => void>();
  const move = (next: LayoutCamera) => {
    pose = next;
    for (const viewer of viewers) viewer(pose);
  };
  return {
    subscribe(viewer: (pose: LayoutCamera) => void) {
      viewers.add(viewer);
      viewer(pose);
      return () => void viewers.delete(viewer);
    },
    move,
    reset: () => move(initial),
    raise(metres: number) {
      const [x, y, z] = pose.position;
      const [tx, ty, tz] = pose.target;
      move({ position: [x, y + metres, z], target: [tx, ty + metres, tz], zoom: pose.zoom });
    },
  };
}

export type LayoutCameraLink = ReturnType<typeof sharedLayoutCamera>;
