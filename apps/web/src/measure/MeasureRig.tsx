import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  Vector2,
  Vector3,
  type Camera,
  type Mesh,
  type Object3D,
} from 'three';
import { projectLabel } from '../geom/projectLabel';
import type { Measurement, Point } from './measure';

const CLICK_SLOP = 6;
const MARKER_PX = 6;
const SPAN_PX = 1.5;
const UP = new Vector3(0, 1, 0);

function pixelAt(camera: Camera, height: number, at: Vector3): number {
  if (camera instanceof PerspectiveCamera) {
    const fov = (camera.fov * Math.PI) / 180;
    return (2 * camera.position.distanceTo(at) * Math.tan(fov / 2)) / camera.zoom / height;
  }
  if (camera instanceof OrthographicCamera)
    return (camera.top - camera.bottom) / camera.zoom / height;
  return 0.01;
}

function modelPart(object: Object3D) {
  for (let o: Object3D | null = object; o; o = o.parent) {
    if (!o.visible || o.userData.overlay === true) return false;
  }
  return 'isMesh' in object;
}

export function pickPoint(scene: Object3D, camera: Camera, ndc: Vector2): Point | undefined {
  const raycaster = new Raycaster();
  raycaster.setFromCamera(ndc, camera);
  raycaster.camera = camera;
  const hit = raycaster.intersectObject(scene, true).find((h) => modelPart(h.object));
  return hit && [hit.point.x, hit.point.y, hit.point.z];
}

type Press = Pick<PointerEvent, 'button' | 'pointerId' | 'clientX' | 'clientY'>;

export function clickPicker(at: (x: number, y: number) => void) {
  let press: { id: number; x: number; y: number } | undefined;
  return {
    down(e: Press) {
      if (press && press.id !== e.pointerId) return void (press = undefined);
      press = e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : undefined;
    },
    up(e: Press) {
      const p = press;
      if (p?.id !== e.pointerId) return;
      press = undefined;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) <= CLICK_SLOP) at(e.clientX, e.clientY);
    },
    cancel() {
      press = undefined;
    },
  };
}

export interface MeasureRigProps {
  points: Measurement;
  onPick(point: Point | undefined): void;
  pickRef: RefObject<((x: number, y: number) => void) | undefined>;
  labelRef: RefObject<HTMLElement | null>;
}

export function MeasureRig({ points, onPick, pickRef, labelRef }: MeasureRigProps) {
  const { gl, camera, scene, invalidate } = useThree();
  const onPickRef = useRef(onPick);
  useEffect(() => {
    onPickRef.current = onPick;
  });

  useEffect(() => {
    const canvas = gl.domElement;
    const at = (x: number, y: number) => {
      const r = canvas.getBoundingClientRect();
      const ndc = new Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      onPickRef.current(pickPoint(scene, camera, ndc));
    };
    pickRef.current = (fx, fy) => {
      const r = canvas.getBoundingClientRect();
      at(r.left + fx * r.width, r.top + fy * r.height);
    };
    const { down, up, cancel } = clickPicker(at);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      pickRef.current = undefined;
    };
  }, [gl, camera, scene, pickRef]);

  useEffect(() => invalidate(), [invalidate, points]);

  const markers = useRef<(Mesh | null)[]>([]);
  const span = useRef<Mesh>(null);
  const scratch = useMemo(() => ({ a: new Vector3(), b: new Vector3(), mid: new Vector3() }), []);
  useFrame(({ camera: eye, size }) => {
    points.forEach((p, i) => {
      markers.current[i]?.scale.setScalar(
        MARKER_PX * pixelAt(eye, size.height, scratch.a.set(...p)),
      );
    });
    const [a, b] = points;
    const bar = span.current;
    if (a && b && bar) {
      scratch.a.set(...a);
      scratch.b.set(...b);
      scratch.mid.addVectors(scratch.a, scratch.b).multiplyScalar(0.5);
      const length = scratch.a.distanceTo(scratch.b);
      const r = SPAN_PX * pixelAt(eye, size.height, scratch.mid);
      bar.position.copy(scratch.mid);
      if (length > 0)
        bar.quaternion.setFromUnitVectors(UP, scratch.b.sub(scratch.a).divideScalar(length));
      bar.scale.set(r, length, r);
    }
    const label = labelRef.current;
    if (!label) return;
    const at =
      a &&
      b &&
      projectLabel([scratch.mid.x, scratch.mid.y, scratch.mid.z], eye, size.width, size.height);
    label.style.setProperty('visibility', at ? 'visible' : 'hidden');
    if (at)
      label.style.setProperty(
        'transform',
        `translate3d(${at.x}px, ${at.y}px, 0) translate(-50%, -150%)`,
      );
  });

  return (
    <group userData={{ overlay: true }}>
      {points.map((p, i) => (
        <mesh
          key={i}
          ref={(m) => void (markers.current[i] = m)}
          position={p as [number, number, number]}
          renderOrder={10}
        >
          <sphereGeometry args={[1, 16, 12]} />
          <meshBasicMaterial color="#5a4fd8" depthTest={false} transparent />
        </mesh>
      ))}
      {points.length === 2 && (
        <mesh ref={span} renderOrder={10}>
          <cylinderGeometry args={[1, 1, 1, 8]} />
          <meshBasicMaterial color="#5a4fd8" depthTest={false} transparent />
        </mesh>
      )}
    </group>
  );
}
