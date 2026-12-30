import type { Object3D } from 'three';

export const UNSEEN = 'unseenUntilCaptured';
export const MARKER = 'markerNeverCaptured';

export function seenWhile<T>(scene: Object3D, draw: () => T): T {
  const unseen: Object3D[] = [];
  const markers: Object3D[] = [];
  scene.traverse((object) => {
    if (object.userData[UNSEEN] === true && !object.visible) unseen.push(object);
    else if (object.userData[MARKER] === true && object.visible) markers.push(object);
  });
  for (const object of unseen) object.visible = true;
  for (const object of markers) object.visible = false;
  try {
    return draw();
  } finally {
    for (const object of unseen) object.visible = false;
    for (const object of markers) object.visible = true;
  }
}
