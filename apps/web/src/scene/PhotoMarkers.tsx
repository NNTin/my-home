import { Billboard } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Group, Mesh, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { PhotoPose } from '@my-home/shared';
import type { Vec3 } from '../geom/types';
import { turnRose, type RoseTarget } from '../compass/Compass';
import { onCanvas } from './canvasEvent';
import { matchingVerticalFov } from '../photos/frustum';
import { CAMERA, TRIPOD, VIEW_HALF_ANGLE, VIEW_LENGTH } from '../live-feed/figures';
import { EYE_HEIGHT } from '../walk/world';
import { MARKER } from '../lighting/unseen';
import { useRequestMarkerProbe } from './useRequestMarkerProbe';

export const NEVER_CAPTURED = { [MARKER]: true };

export interface PhotoMarkerView {
  id: string;
  position: Vec3;
  corners: Vec3[];
  selected: boolean;
  measured?: boolean;
}

export const MARKER_COLOR = '#1d1a4a';
export const SELECTED_COLOR = '#ff5fa8';

export function frustumLines(apex: Vec3, corners: readonly Vec3[]): Float32Array {
  const [a, b, c, d] = corners as [Vec3, Vec3, Vec3, Vec3];
  return new Float32Array([apex, a, apex, b, apex, c, apex, d, a, b, b, c, c, d, d, a].flat());
}
const CONE_OPACITY = 0.35;

const MARKER_FULL_SIZE_DISTANCE = 7;
const MARKER_MAX_SCALE = 3;

export const markerScale = (distance: number) =>
  Math.min(MARKER_MAX_SCALE, Math.max(1, distance / MARKER_FULL_SIZE_DISTANCE));

const MARKER_RADIUS = 0.07;
const TAP_RADIUS = 0.2;
const TOUCH_TAP_RADIUS = 0.4;
const TAP_MAX_SCALE = 2;

export const markerTapRadius = (scale: number, touch: boolean) =>
  Math.max(
    MARKER_RADIUS * scale * 1.1,
    (touch ? TOUCH_TAP_RADIUS : TAP_RADIUS) * Math.min(scale, TAP_MAX_SCALE),
  );

function PhotoMarker({
  marker,
  touch,
  onSelect,
}: {
  marker: PhotoMarkerView;
  touch: boolean;
  onSelect(id: string): void;
}) {
  const lines = useMemo(() => frustumLines(marker.position, marker.corners), [marker]);
  const color = marker.selected ? SELECTED_COLOR : MARKER_COLOR;
  const head = useRef<Group>(null);
  const tap = useRef<Mesh>(null);
  useFrame(({ camera }) => {
    const group = head.current;
    if (!group) return;
    const scale = markerScale(camera.position.distanceTo(group.position));
    group.scale.setScalar(scale);
    tap.current?.scale.setScalar(markerTapRadius(scale, touch) / scale);
  });
  return (
    <group>
      <group ref={head} position={marker.position}>
        <mesh>
          <sphereGeometry args={[MARKER_RADIUS, 16, 12]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.2} />
        </mesh>
        <mesh
          ref={tap}
          onClick={(e) => {
            if (!onCanvas(e.nativeEvent)) return;
            e.stopPropagation();
            onSelect(marker.id);
          }}
        >
          <sphereGeometry args={[1, 12, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        {marker.measured && (
          <Billboard>
            <mesh renderOrder={2}>
              <ringGeometry args={[0.2, 0.27, 32]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthTest={false} />
            </mesh>
            <mesh renderOrder={3}>
              <ringGeometry args={[0.215, 0.255, 32]} />
              <meshBasicMaterial color={color} transparent depthTest={false} />
            </mesh>
          </Billboard>
        )}
      </group>
      <lineSegments renderOrder={marker.selected ? 1 : 0}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines, 3]} />
        </bufferGeometry>
        <lineBasicMaterial
          color={color}
          transparent={!marker.selected}
          opacity={marker.selected ? 1 : CONE_OPACITY}
          depthWrite={marker.selected}
        />
      </lineSegments>
    </group>
  );
}

export function PhotoMarkers({
  markers,
  touch = false,
  onSelect,
}: {
  markers: PhotoMarkerView[];
  touch?: boolean;
  onSelect(id: string): void;
}) {
  return (
    <group userData={NEVER_CAPTURED}>
      {markers.map((marker) => (
        <PhotoMarker key={marker.id} marker={marker} touch={touch} onSelect={onSelect} />
      ))}
    </group>
  );
}

export interface RequestGhostView {
  id: string;
  position: Vec3;
  yaw: number | null;
  pitch: number | null;
  active: boolean;
}

const LEGS = [0, 1, 2].map((leg) => (leg * 2 * Math.PI) / 3 + Math.PI / 6);
const HEAD_AT = EYE_HEIGHT - CAMERA.height / 2;
const LEG_LENGTH = Math.hypot(HEAD_AT, TRIPOD.spread);
const LEG_LEAN = Math.atan2(TRIPOD.spread, HEAD_AT);
const FRUSTUM_RADIUS = VIEW_LENGTH * Math.tan(VIEW_HALF_ANGLE);

function RequestCamera({ ghost }: { ghost: RequestGhostView }) {
  const color = ghost.active ? '#ffd23f' : '#7ee0ff';
  return (
    <group position={ghost.position} rotation={[0, ghost.yaw ?? 0, 0]}>
      {LEGS.map((turn) => (
        <group key={turn} rotation={[0, turn, 0]}>
          <mesh position={[TRIPOD.spread / 2, HEAD_AT / 2, 0]} rotation={[0, 0, LEG_LEAN]}>
            <cylinderGeometry args={[TRIPOD.leg, TRIPOD.leg, LEG_LENGTH, 6]} />
            <meshStandardMaterial color={color} />
          </mesh>
        </group>
      ))}
      <group position={[0, EYE_HEIGHT, 0]} rotation={[ghost.pitch ?? 0, 0, 0]}>
        <mesh>
          <boxGeometry args={[CAMERA.width, CAMERA.height, CAMERA.depth]} />
          <meshStandardMaterial color={color} />
        </mesh>
        <mesh position={[0, 0, -CAMERA.depth / 2 - 0.03]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[CAMERA.lens, CAMERA.lens, 0.06, 12]} />
          <meshStandardMaterial color={color} />
        </mesh>
        {ghost.yaw !== null && (
          <mesh position={[0, 0, -VIEW_LENGTH / 2]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[FRUSTUM_RADIUS, VIEW_LENGTH, 4, 1, true, Math.PI / 4]} />
            <meshBasicMaterial color={color} transparent opacity={0.25} depthWrite={false} />
          </mesh>
        )}
      </group>
    </group>
  );
}

export function RequestGhosts({ ghosts }: { ghosts: RequestGhostView[] }) {
  useRequestMarkerProbe(ghosts.length);
  return (
    <group userData={NEVER_CAPTURED}>
      {ghosts.map((ghost) => (
        <RequestCamera key={ghost.id} ghost={ghost} />
      ))}
    </group>
  );
}

export interface Viewpoint {
  pose: PhotoPose;
  roll: number;
  fovH: number;
  aspect: number;
  near?: number;
}

interface KeptCamera {
  position: Vector3;
  quaternion: Quaternion;
  fov: number;
  near: number;
}

export function ViewpointRig({ viewpoint, rose }: { viewpoint: Viewpoint; rose?: RoseTarget }) {
  const get = useThree((s) => s.get);
  const kept = useRef<KeptCamera>(undefined);
  useEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const before = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      fov: camera.fov,
      near: camera.near,
    };
    kept.current = before;
    return () => {
      camera.position.copy(before.position);
      camera.quaternion.copy(before.quaternion);
      camera.fov = before.fov;
      camera.near = before.near;
      camera.updateProjectionMatrix();
      get().invalidate();
    };
  }, [get]);
  useEffect(() => get().invalidate(), [get, viewpoint]);

  useFrame((state) => {
    const camera = state.camera as PerspectiveCamera;
    const { pose } = viewpoint;
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.rotation.set(pose.pitch, pose.yaw, viewpoint.roll, 'YXZ');
    if (rose) turnRose(rose, pose.yaw);
    const fov =
      (matchingVerticalFov(viewpoint.fovH, viewpoint.aspect, state.size.width / state.size.height) *
        180) /
      Math.PI;
    const near = viewpoint.near ?? kept.current?.near ?? camera.near;
    if (Math.abs(camera.fov - fov) > 1e-3 || camera.near !== near) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}
