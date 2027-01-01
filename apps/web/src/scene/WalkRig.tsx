import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import { inScope } from '../scope/scope';
import type { Group, PerspectiveCamera, Vector3 } from 'three';
import { turnRose, type RoseTarget } from '../compass/Compass';
import { FOOTPRINT, footprints } from '../live-feed/figures';
import type { Figure } from '../walk/figure';
import { EYE_HEIGHT, FIGURE_HEIGHT, FIGURE_RADIUS } from '../walk/world';
import { DrawAccess } from './DrawAccess';
import { useFrameControl } from './Frame';
import { useCalmCamera } from '../graphics/calm';
import type { ShotAccess } from './useModelShot';
import { useFrameRequest } from '../graphics/frameRequests';
import type { HomeScene } from '../builder/buildHome';
import { RoomCulling } from './RoomCulling';

export interface WalkRigProps {
  figure: RefObject<Figure>;
  view: 'first' | 'third';
  draw?: ShotAccess | undefined;
}

export const walkEye = (walk: WalkRigProps | undefined) =>
  walk?.view === 'first' || walk?.draw?.shot !== undefined;

interface Props extends WalkRigProps {
  rose?: RoseTarget;
  scene?: HomeScene;
}

const FIRST_PERSON_FOV = 70;
const ORBIT_FOV = 45;
const HEIGHT_EASE = 12;

const HEIGHT_SETTLED = 0.002;

const FIGURE = { figure: true };

export const easedFeet = (feet: number, to: number, dt: number, calm: boolean): number =>
  calm ? to : feet + (to - feet) * Math.min(1, dt * HEIGHT_EASE);

export const sameFigure = (a: Figure, b: Figure) =>
  a.x === b.x && a.y === b.y && a.z === b.z && a.yaw === b.yaw && a.pitch === b.pitch;

interface OrbitLike {
  target: Vector3;
  update(): void;
}

export function WalkRig({ figure, view, rose, draw, scene }: Props) {
  const get = useThree((s) => s.get);
  const group = useRef<Group>(null);
  const feet = useRef(figure.current.y);

  const invalidate = useFrameRequest('walk-rig');
  const frame = useFrameControl();
  const calm = useCalmCamera();
  useEffect(
    () =>
      inScope((scope) => {
        let last: Figure | undefined;
        let walking = false;
        const watch = () => {
          const f = figure.current;
          const moved = !last || !sameFigure(f, last);
          if (moved) {
            last = f;
            if (view === 'third') frame?.castersChanged();
            invalidate();
          }
          if (moved !== walking) frame?.governor.setMoving('walk', (walking = moved));
          scope.frame(watch);
        };
        scope.frame(watch);
        scope.onEnd(() => frame?.governor.setMoving('walk', false));
      }),
    [figure, invalidate, frame, view],
  );

  useEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const now = () => figure.current;
    const f = now();
    camera.fov = view === 'first' ? FIRST_PERSON_FOV : ORBIT_FOV;
    camera.updateProjectionMatrix();
    if (view === 'third') {
      camera.position.set(f.x + Math.sin(f.yaw) * 3, f.y + 11, f.z + Math.cos(f.yaw) * 3);
    }
    return () => {
      camera.fov = ORBIT_FOV;
      camera.updateProjectionMatrix();
      if (view === 'first') {
        const at = now();
        camera.position.set(at.x + 5, at.y + 9, at.z + 8);
      }
    };
  }, [get, figure, view]);

  useFrame((state, dt) => {
    const { camera } = state;
    const controls = state.controls as OrbitLike | null;
    const f = figure.current;
    feet.current = easedFeet(feet.current, f.y, dt, calm);
    if (Math.abs(f.y - feet.current) > HEIGHT_SETTLED) {
      if (view === 'third') frame?.castersChanged();
      else invalidate();
    } else feet.current = f.y;
    const y = feet.current;
    group.current?.position.set(f.x, y, f.z);
    if (group.current) group.current.rotation.y = f.yaw;
    if (view === 'first') {
      camera.position.set(f.x, y + EYE_HEIGHT, f.z);
      camera.rotation.set(f.pitch, f.yaw, 0, 'YXZ');
      if (rose) turnRose(rose, f.yaw);
    } else if (controls) {
      const dx = f.x - controls.target.x;
      const dy = y + 1 - controls.target.y;
      const dz = f.z - controls.target.z;
      camera.position.set(camera.position.x + dx, camera.position.y + dy, camera.position.z + dz);
      controls.target.set(f.x, y + 1, f.z);
      controls.update();
    }
  });

  const body = FIGURE_HEIGHT - 2 * FIGURE_RADIUS;
  return (
    <group ref={group}>
      {draw && <DrawAccess {...draw} />}
      {scene && <RoomCulling scene={scene} active={view === 'first'} />}
      <group visible={view === 'third'} userData={FIGURE}>
        <mesh position={[0, FIGURE_RADIUS + body / 2, 0]} castShadow>
          <capsuleGeometry args={[FIGURE_RADIUS, body, 6, 16]} />
          <meshStandardMaterial color="#e4572e" />
        </mesh>
        <mesh position={[0, EYE_HEIGHT, -FIGURE_RADIUS - 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.1, 0.3, 12]} />
          <meshStandardMaterial color="#ffd23f" />
        </mesh>
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[FIGURE_RADIUS + 0.05, FIGURE_RADIUS + 0.12, 24]} />
          <meshBasicMaterial color="#e4572e" />
        </mesh>
        {footprints().map(({ x, z }) => (
          <mesh
            key={x}
            position={[x, 0.035, z - FIGURE_RADIUS - 0.25]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[FOOTPRINT.width, FOOTPRINT.length, 1]}
          >
            <circleGeometry args={[0.5, 16]} />
            <meshBasicMaterial color="#e4572e" />
          </mesh>
        ))}
      </group>
    </group>
  );
}
