import { PerspectiveCamera, type Camera, type Object3D } from 'three';
import { matchingVerticalFov } from '../photos/frustum';
import { RENDER_TIER, type ModelShot } from '../photos/modelRender';
import type { Tier } from '../quality/governor';

export interface PoseDraw {
  state(): {
    gl: {
      getPixelRatio(): number;
      setPixelRatio(ratio: number): void;
      setSize(width: number, height: number, style?: boolean): void;
      getContext(): { isContextLost(): boolean };
      domElement: {
        toBlob(done: (blob: Blob | null) => void, type?: string, quality?: number): void;
      };
    };
    scene: Object3D;
    camera: Camera;
    size: { width: number; height: number };
    invalidate(): void;
  };
  frame: { idle(): Promise<void>; drawNow(tier: Tier): void };
}

const JPEG_QUALITY = 0.92;
export const NO_PICTURE = 'the 3D view gave no picture';
export const NO_CAMERA = 'the 3D view has no perspective camera';
export const CONTEXT_LOST = 'the 3D view lost its graphics context: reload the page';

const notModel = (object: Object3D) =>
  object.userData.overlay === true || object.userData.figure === true;

function hideAllButTheModel(scene: Object3D): Object3D[] {
  const hidden: Object3D[] = [];
  scene.traverse((object) => {
    if (!object.visible || !notModel(object)) return;
    object.visible = false;
    hidden.push(object);
  });
  return hidden;
}

function aim(camera: PerspectiveCamera, shot: ModelShot) {
  const { position, yaw, pitch } = shot.pose;
  const viewAspect = shot.width / shot.height;
  camera.position.set(position.x, position.y, position.z);
  camera.rotation.set(pitch, yaw, shot.roll, 'YXZ');
  camera.fov = (matchingVerticalFov(shot.fovH, shot.aspect, viewAspect) * 180) / Math.PI;
  camera.aspect = viewAspect;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

export async function renderPose(draw: PoseDraw, shot: ModelShot): Promise<Blob> {
  await draw.frame.idle();
  const { gl, scene, size, camera, invalidate } = draw.state();
  if (!(camera instanceof PerspectiveCamera)) throw new Error(NO_CAMERA);
  if (gl.getContext().isContextLost()) throw new Error(CONTEXT_LOST);
  const ratio = gl.getPixelRatio();
  const kept = {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    fov: camera.fov,
    aspect: camera.aspect,
  };
  const hidden = hideAllButTheModel(scene);
  let picture: Promise<Blob | null>;
  try {
    gl.setPixelRatio(1);
    gl.setSize(shot.width, shot.height, false);
    aim(camera, shot);
    draw.frame.drawNow(RENDER_TIER);
    picture = new Promise((resolve) => gl.domElement.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  } finally {
    for (const object of hidden) object.visible = true;
    gl.setPixelRatio(ratio);
    gl.setSize(size.width, size.height, false);
    camera.position.copy(kept.position);
    camera.quaternion.copy(kept.quaternion);
    camera.fov = kept.fov;
    camera.aspect = kept.aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    invalidate();
  }
  const blob = await picture;
  if (!blob) throw new Error(NO_PICTURE);
  return blob;
}
