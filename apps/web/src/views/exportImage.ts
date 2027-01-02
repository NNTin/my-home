import type { RootState } from '@react-three/fiber';
import type { Object3D } from 'three';
import type { FrameControl } from '../scene/Frame';
import { createScope } from '../scope/scope';
import { exportSize, imageName } from './named';

export async function exportImage(state: RootState, frame: FrameControl): Promise<Blob> {
  if (!(await frame.beautifulReady())) throw new Error('the beautiful tier is not available');
  await frame.idle();
  const { gl, scene, size } = state;
  const ratio = gl.getPixelRatio();
  const hidden: Object3D[] = [];
  scene.traverse((object) => {
    if (object.userData.overlay !== true || !object.visible) return;
    object.visible = false;
    hidden.push(object);
  });
  let png: Promise<Blob | null>;
  try {
    gl.setPixelRatio(exportSize(size.width, size.height).ratio);
    frame.drawNow('beautiful');
    png = new Promise((resolve) => gl.domElement.toBlob(resolve, 'image/png'));
  } finally {
    for (const object of hidden) object.visible = true;
    gl.setPixelRatio(ratio);
    frame.drawNow(frame.governor.shownTier);
  }
  const blob = await png;
  if (!blob) throw new Error('the canvas gave no image');
  return blob;
}

const downloads = createScope();

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  downloads.after(10_000, () => URL.revokeObjectURL(url));
}

export async function saveImage(state: RootState, frame: FrameControl, view: string) {
  download(await exportImage(state, frame), imageName(view, new Date()));
}
