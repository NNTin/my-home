import type { RootState } from '@react-three/fiber';
import type { Captured, CaptureRequest, ViewerCamera } from '@my-home/shared/viewer';
import type { Object3D, PerspectiveCamera, Vector3 } from 'three';
import type { FrameControl } from '../scene/Frame';

const JPEG_QUALITY = 0.85;
const PREFIX = 'data:image/jpeg;base64,';

type Drawn = Pick<RootState, 'gl' | 'scene' | 'camera' | 'size' | 'controls' | 'invalidate'>;

export function cameraOf(
  state: Pick<RootState, 'camera' | 'controls'>,
  fallback: readonly [number, number, number],
): ViewerCamera {
  const camera = state.camera as PerspectiveCamera;
  const target = (state.controls as { target?: { x: number; y: number; z: number } } | null)
    ?.target;
  return {
    position: [camera.position.x, camera.position.y, camera.position.z],
    target: target ? [target.x, target.y, target.z] : [fallback[0], fallback[1], fallback[2]],
    fov: camera.fov,
  };
}

export type NearOf = (position: readonly [number, number, number]) => number;

export async function captureView(
  drawn: () => Drawn,
  frame: Pick<FrameControl, 'idle' | 'drawNow'>,
  request: CaptureRequest,
  shown: ViewerCamera,
  nearOf?: NearOf,
): Promise<Captured> {
  await frame.idle();
  const state = drawn();
  const { gl, scene, size } = state;
  const camera = state.camera as PerspectiveCamera;
  const ratio = gl.getPixelRatio();
  const kept = {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    fov: camera.fov,
    aspect: camera.aspect,
    near: camera.near,
  };
  const taken = request.camera ?? shown;
  const orbit = (state.controls as { target?: Vector3; update?(): unknown } | null) ?? undefined;
  const aimed = orbit?.target?.clone();
  const hidden: Object3D[] = [];
  scene.traverse((object) => {
    if (object.userData.overlay !== true || !object.visible) return;
    object.visible = false;
    hidden.push(object);
  });
  let url: string;
  try {
    gl.setPixelRatio(1);
    gl.setSize(request.width, request.height, false);
    camera.position.set(...taken.position);
    orbit?.target?.set(...taken.target);
    camera.lookAt(...taken.target);
    camera.fov = taken.fov;
    camera.aspect = request.width / request.height;
    if (nearOf) camera.near = nearOf(taken.position);
    camera.updateProjectionMatrix();
    frame.drawNow('fast');
    url = gl.domElement.toDataURL('image/jpeg', JPEG_QUALITY);
  } finally {
    for (const object of hidden) object.visible = true;
    gl.setPixelRatio(ratio);
    gl.setSize(size.width, size.height, false);
    camera.position.copy(kept.position);
    if (aimed) orbit?.target?.copy(aimed);
    camera.quaternion.copy(kept.quaternion);
    camera.fov = kept.fov;
    camera.aspect = kept.aspect;
    camera.near = kept.near;
    camera.updateProjectionMatrix();
    state.invalidate();
  }
  if (!url.startsWith(PREFIX) || url.length <= PREFIX.length)
    throw new Error('The canvas gave no picture');
  return {
    mimeType: 'image/jpeg',
    data: url.slice(PREFIX.length),
    width: request.width,
    height: request.height,
    camera: taken,
  };
}
