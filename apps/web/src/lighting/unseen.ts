import type { Object3D } from 'three';

export const UNSEEN = 'unseenUntilCaptured';

export function seenWhile<T>(scene: Object3D, draw: () => T): T {
  const unseen: Object3D[] = [];
  scene.traverse((object) => {
    if (object.userData[UNSEEN] === true && !object.visible) unseen.push(object);
  });
  for (const object of unseen) object.visible = true;
  try {
    return draw();
  } finally {
    for (const object of unseen) object.visible = false;
  }
}
