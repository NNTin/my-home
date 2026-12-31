import type { PtzState } from '@my-home/shared';
import { useEffect, useMemo } from 'react';
import { DoubleSide, type Group } from 'three';
import { lensView } from '../cameras/look';
import { usePtz, type PlacedCamera } from '../cameras/ptz-store';
import type { Vec3 } from '../geom/types';
import { frustumCorners } from '../photos/frustum';
import type { FurnitureView } from './FurnitureLayer';
import { cameraInset } from './cameraInset';
import { CameraInsetRig } from './CameraInsetRig';
import type { RoseTarget } from '../compass/Compass';
import {
  frustumLines,
  MARKER_COLOR,
  NEVER_CAPTURED,
  SELECTED_COLOR,
  ViewpointRig,
  type Viewpoint,
} from './PhotoMarkers';
import { useFrameRequest } from '../graphics/frameRequests';

export const CAMERA_FRUSTUM_LENGTH = 1.5;
const FACE_OPACITY = 0.12;

export interface CameraFrustumShape {
  apex: Vec3;
  corners: Vec3[];
}

export function cameraFrustum(
  placed: Pick<FurnitureView, 'position' | 'rotationY'>,
  state: PtzState,
  camera: PlacedCamera,
): CameraFrustumShape {
  const view = lensView(placed, state, camera.capability);
  const { x, y, z } = view.pose.position;
  return {
    apex: [x, y, z],
    corners: frustumCorners(view.pose, view.fovH, view.aspect, CAMERA_FRUSTUM_LENGTH),
  };
}

export function frustumFaces({ apex, corners }: CameraFrustumShape): Float32Array {
  const [a, b, c, d] = corners as [Vec3, Vec3, Vec3, Vec3];
  return new Float32Array([apex, a, b, apex, b, c, apex, c, d, apex, d, a].flat());
}

const noHit = () => undefined;

const EdgeMaterial = () => <lineBasicMaterial color={SELECTED_COLOR} />;

const SideMaterial = () => (
  <meshBasicMaterial
    color={MARKER_COLOR}
    transparent
    opacity={FACE_OPACITY}
    depthWrite={false}
    side={DoubleSide}
  />
);

const NOTHING = new Float32Array(0);

function FrustumMaterialsAhead() {
  return (
    <group name="frustum-materials-ahead">
      <lineSegments raycast={noHit}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[NOTHING, 3]} />
        </bufferGeometry>
        <EdgeMaterial />
      </lineSegments>
      <mesh raycast={noHit}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[NOTHING, 3]} />
        </bufferGeometry>
        <SideMaterial />
      </mesh>
    </group>
  );
}

function Frustum({ piece, camera }: { piece: FurnitureView; camera: PlacedCamera }) {
  const state = usePtz(piece.id, camera) ?? camera.home;
  const invalidate = useFrameRequest('camera-frustum');
  const [x, y, z] = piece.position;
  const turn = piece.rotationY;
  const geometry = useMemo(() => {
    const shape = cameraFrustum({ position: [x, y, z], rotationY: turn }, state, camera);
    return { lines: frustumLines(shape.apex, shape.corners), faces: frustumFaces(shape) };
  }, [x, y, z, turn, state, camera]);
  useEffect(() => invalidate(), [geometry, invalidate]);
  return (
    <group name={`frustum-${piece.id}`}>
      <lineSegments raycast={noHit} renderOrder={1}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[geometry.lines, 3]} />
        </bufferGeometry>
        <EdgeMaterial />
      </lineSegments>
      <mesh raycast={noHit}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[geometry.faces, 3]} />
        </bufferGeometry>
        <SideMaterial />
      </mesh>
    </group>
  );
}

const hiddenInInset = (group: Group | null) => {
  cameraInset.hideWhileDrawing(group ?? undefined);
  return () => cameraInset.hideWhileDrawing(undefined);
};

export function CameraFrustums({ items }: { items: readonly FurnitureView[] }) {
  return (
    <>
      <group userData={NEVER_CAPTURED} ref={hiddenInInset}>
        {items.some((piece) => piece.camera) && <FrustumMaterialsAhead />}
        {items.map((piece) =>
          piece.selected && piece.camera ? (
            <Frustum key={piece.id} piece={piece} camera={piece.camera} />
          ) : null,
        )}
      </group>
      <CameraInsetRig items={items} />
    </>
  );
}

export function LensOrFrustums({
  viewpoint,
  rose,
  items,
}: {
  viewpoint: Viewpoint | undefined;
  rose: RoseTarget;
  items: readonly FurnitureView[];
}) {
  return viewpoint ? (
    <ViewpointRig viewpoint={viewpoint} rose={rose} />
  ) : (
    <CameraFrustums items={items} />
  );
}
