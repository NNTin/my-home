import { Billboard } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Group, Mesh, PerspectiveCamera } from 'three';
import type { PhotoPose } from '@my-home/shared';
import type { Vec3 } from '../geom/types';
import { turnRose, type RoseTarget } from '../compass/Compass';
import { onCanvas } from './canvasEvent';
import { matchingVerticalFov } from '../photos/frustum';
import { EYE_HEIGHT, FIGURE_HEIGHT, FIGURE_RADIUS } from '../walk/world';

export interface PhotoMarkerView {
  id: string;
  position: Vec3;
  corners: Vec3[];
  selected: boolean;
  measured?: boolean;
}

const MARKER_COLOR = '#1f6feb';
const SELECTED_COLOR = '#ffd23f';

const MARKER_FULL_SIZE_DISTANCE = 7;
const MARKER_MAX_SCALE = 5;

export const markerScale = (distance: number) =>
  Math.min(MARKER_MAX_SCALE, Math.max(1, distance / MARKER_FULL_SIZE_DISTANCE));

const MARKER_RADIUS = 0.12;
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
  const lines = useMemo(() => {
    const [a, b, c, d] = marker.corners as [Vec3, Vec3, Vec3, Vec3];
    const p = marker.position;
    return new Float32Array([p, a, p, b, p, c, p, d, a, b, b, c, c, d, d, a].flat());
  }, [marker]);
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
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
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
      <lineSegments>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={color} />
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
  return markers.map((marker) => (
    <PhotoMarker key={marker.id} marker={marker} touch={touch} onSelect={onSelect} />
  ));
}

export interface RequestGhostView {
  id: string;
  position: Vec3;
  yaw: number | null;
  active: boolean;
}

export function RequestGhosts({ ghosts }: { ghosts: RequestGhostView[] }) {
  const body = FIGURE_HEIGHT - 2 * FIGURE_RADIUS;
  return ghosts.map((ghost) => {
    const color = ghost.active ? '#ffd23f' : '#7ee0ff';
    return (
      <group key={ghost.id} position={ghost.position} rotation={[0, ghost.yaw ?? 0, 0]}>
        <mesh position={[0, FIGURE_RADIUS + body / 2, 0]}>
          <capsuleGeometry args={[FIGURE_RADIUS, body, 6, 16]} />
          <meshStandardMaterial color={color} transparent opacity={0.35} depthWrite={false} />
        </mesh>
        {ghost.yaw !== null && (
          <mesh position={[0, EYE_HEIGHT, -FIGURE_RADIUS - 0.25]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.12, 0.5, 12]} />
            <meshStandardMaterial color={color} transparent opacity={0.7} />
          </mesh>
        )}
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[FIGURE_RADIUS + 0.1, FIGURE_RADIUS + 0.22, 24]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
    );
  });
}

export interface Viewpoint {
  pose: PhotoPose;
  roll: number;
  fovH: number;
  aspect: number;
}

export function ViewpointRig({ viewpoint, rose }: { viewpoint: Viewpoint; rose?: RoseTarget }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const { x, y, z } = viewpoint.pose.position;
    get().invalidate();
    return () => {
      camera.fov = 45;
      camera.updateProjectionMatrix();
      camera.position.set(x + 5, y + 8, z + 8);
      get().invalidate();
    };
  }, [get, viewpoint]);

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
    if (Math.abs(camera.fov - fov) > 1e-3) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}
