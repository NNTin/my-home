import { Line, OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { Canvas } from '../controls/Canvas';
import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from 'react';
import { useOrbitControls } from '../controls/orbit';
import { Vector3, type Mesh, type MeshStandardMaterial, type PointLight } from 'three';
import type { Vec3 } from '../geom/types';
import type { PieceModelId } from '@my-home/shared';
import { PartsMesh } from '../scene/PartsMesh';
import { useModelledPieces } from '../scene/modelledPieces';
import type { PlacedCamera } from '../cameras/ptz-store';
import { PieceModelsHeld } from '../scene/PieceModelSlots';
import { projectLabel } from '../geom/projectLabel';
import type { DimensionLine, Part, PieceEmitter } from '../catalog/types';
import { inspectorRest } from './rest';
import { useFrameRequest } from '../graphics/frameRequests';

export const MAX_LABELS = 8;
const VIEW_FROM = new Vector3(0.9, 0.6, 1.8).normalize();
const VIEW_FROM_BELOW = new Vector3(0.9, -0.6, 1.8).normalize();
const FOV = 35;
const DIMENSION_COLOR = '#1f4e8c';
const TICK = 0.03;
const PREVIEW_LIGHT = 0.1;

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

export function boundsOf(parts: readonly Part[], lines: readonly DimensionLine[] = []): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const add = (p: readonly number[], half: readonly number[] = [0, 0, 0]) => {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, p[i]! - half[i]!);
      max[i] = Math.max(max[i]!, p[i]! + half[i]!);
    }
  };
  for (const part of parts) {
    const [sx, uy, uz] = part.size;
    const abs = (angle: number) => [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))] as const;
    const [cx, sn] = abs(part.rotationX ?? 0);
    const [sy, sz] = [uy * cx + uz * sn, uy * sn + uz * cx];
    const [cy, sm] = abs(part.rotationY);
    add(part.center, [(sx * cy + sz * sm) / 2, sy / 2, (sx * sm + sz * cy) / 2]);
  }
  for (const line of lines) {
    add(line.from);
    add(line.to);
  }
  if (!Number.isFinite(min[0])) return { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] };
  return { min, max };
}

export function fitDistance(radius: number, aspect: number, fov = FOV): number {
  const vertical = (fov * Math.PI) / 360;
  const horizontal = Math.atan(Math.tan(vertical) * (aspect > 0 ? aspect : 1));
  return (radius * 1.1) / Math.sin(Math.min(vertical, horizontal));
}

export function Framer({
  bounds,
  view,
  resetRef,
}: {
  bounds: Bounds;
  view: Vector3;
  resetRef: RefObject<(() => void) | undefined>;
}) {
  const get = useThree((s) => s.get);
  const controls = useOrbitControls();
  const key = [...bounds.min, ...bounds.max].map((n) => n.toFixed(4)).join(',');
  const placed = useRef(false);

  const extent = useEffectEvent(() => {
    const center = new Vector3(...bounds.min).add(new Vector3(...bounds.max)).multiplyScalar(0.5);
    return { center, radius: Math.max(new Vector3(...bounds.max).distanceTo(center), 0.1) };
  });
  useEffect(() => {
    const { center, radius } = extent();
    const frame = (from?: Vector3) => {
      const { camera, size, invalidate } = get();
      const direction =
        from ??
        (controls && placed.current
          ? camera.position.clone().sub(controls.target).normalize()
          : view.clone());
      if (controls) placed.current = true;
      if (controls) {
        const damping = controls.enableDamping;
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = damping;
      }
      const distance = fitDistance(radius, size.width / Math.max(size.height, 1));
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.near = distance / 100;
      camera.far = distance * 100;
      camera.updateProjectionMatrix();
      controls?.target.copy(center);
      controls?.update();
      invalidate();
    };
    frame();
    resetRef.current = () => frame(view.clone());
    return () => {
      resetRef.current = undefined;
    };
  }, [key, controls, get, resetRef, view]);
  return null;
}

const midpoint = (line: DimensionLine): Vec3 => [
  (line.from[0] + line.to[0]) / 2,
  (line.from[1] + line.to[1]) / 2,
  (line.from[2] + line.to[2]) / 2,
];

function DimensionLines({ lines }: { lines: readonly DimensionLine[] }) {
  return (
    <>
      {lines.map((line, i) => {
        const [from, to] = [new Vector3(...line.from), new Vector3(...line.to)];
        const along = to.clone().sub(from).normalize();
        const tick = Math.abs(along.y) > 0.9 ? new Vector3(TICK, 0, 0) : new Vector3(0, TICK, 0);
        const ends = [from, to].flatMap((p) => [p.clone().add(tick), p.clone().sub(tick)]);
        return (
          <Line
            key={i}
            points={[from, to, ...ends]}
            segments
            color={DIMENSION_COLOR}
            lineWidth={2}
            depthTest={false}
            renderOrder={10}
          />
        );
      })}
    </>
  );
}

function DimensionLabelTracker({
  lines,
  layerRef,
}: {
  lines: readonly DimensionLine[];
  layerRef: RefObject<HTMLDivElement | null>;
}) {
  const invalidate = useFrameRequest('inspector');
  const points = useMemo(() => lines.slice(0, MAX_LABELS).map(midpoint), [lines]);
  const scratch = useMemo(() => new Vector3(), []);
  useEffect(() => invalidate(), [points, invalidate]);
  useFrame(({ camera, size }) => {
    const children = layerRef.current?.children ?? [];
    for (let i = 0; i < children.length; i++) {
      const node = children[i] as HTMLElement;
      const at = points[i];
      const p = at && projectLabel(at, camera, size.width, size.height, scratch);
      node.style.setProperty('visibility', p ? 'visible' : 'hidden');
      if (p) {
        node.style.setProperty(
          'transform',
          `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%)`,
        );
      }
    }
  });
  return null;
}

function Ground({ y, size }: { y: number; size: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y - 0.001, 0]} receiveShadow>
      <planeGeometry args={[size, size]} />
      <meshStandardMaterial color="#a6a29b" />
    </mesh>
  );
}

function ReportScene() {
  useFrame(({ scene, gl }) => {
    const canvas = gl.domElement;
    const lights = new Set<string>();
    const glows = new Set<string>();
    scene.traverse((object) => {
      const light = object as PointLight;
      if (light.isPointLight && light.intensity > 0) lights.add(`#${light.color.getHexString()}`);
      const material = (object as Mesh).material as MeshStandardMaterial | undefined;
      if (material?.emissive && material.emissiveIntensity > 0 && material.emissive.getHex() !== 0)
        glows.add(`#${material.emissive.getHexString()}`);
    });
    const report = { lights: [...lights].sort().join(' '), glows: [...glows].sort().join(' ') };
    for (const [key, value] of Object.entries(report))
      if (canvas.dataset[key] !== value) canvas.dataset[key] = value;
  });
  return null;
}

export interface InspectorProps {
  parts: Part[];
  context?: Part[];
  lines: DimensionLine[];
  lights?: PieceEmitter[];
  showDimensions: boolean;
  ground?: number | undefined;
  from?: 'above' | 'below' | undefined;
  touch: boolean;
  resetRef: RefObject<(() => void) | undefined>;
  model?: PieceModelId | undefined;
  camera?: PlacedCamera | undefined;
}

const PREVIEW_PIECE = 'preview';
const AT_ORIGIN: Vec3 = [0, 0, 0];

export function PreviewPiece({
  parts,
  model,
  camera,
}: {
  parts: Part[];
  model?: PieceModelId | undefined;
  camera?: PlacedCamera | undefined;
}) {
  const modelled = useModelledPieces(useThree((s) => s.scene));
  const items = useMemo(
    () => (model ? [{ id: PREVIEW_PIECE, model, position: AT_ORIGIN, rotationY: 0, camera }] : []),
    [model, camera],
  );
  return (
    <>
      <group visible={!modelled.has(PREVIEW_PIECE)}>
        <PartsMesh parts={parts} />
      </group>
      <PieceModelsHeld items={items} />
    </>
  );
}

export function PublishRest() {
  const get = useThree((s) => s.get);
  const rest = useRef<ReturnType<typeof inspectorRest>>(undefined);
  useEffect(() => {
    const made = inspectorRest(() => get().internal.frames > 0);
    rest.current = made;
    return () => made.end();
  }, [get]);
  useFrame(() => rest.current?.drawn());
  return null;
}

export function Inspector({
  parts,
  context = [],
  lines,
  lights = [],
  showDimensions,
  ground,
  from = 'above',
  touch,
  resetRef,
  model,
  camera,
}: InspectorProps) {
  const view = from === 'below' ? VIEW_FROM_BELOW : VIEW_FROM;
  const bounds = useMemo(() => boundsOf(parts, lines), [parts, lines]);
  const groundSize = Math.max(...bounds.max.map((v, i) => v - bounds.min[i]!)) * 4 + 2;
  const layerRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <Canvas
        className="inspector-canvas"
        camera={{ position: view.clone().multiplyScalar(4).toArray(), fov: FOV }}
        dpr={touch ? [1, 1.5] : [1, 2]}
        frameloop="demand"
        style={{ touchAction: 'none' }}
      >
        <color attach="background" args={['#cfdde8']} />
        <hemisphereLight args={['#ffffff', '#5b5040', 1.1]} />
        <directionalLight position={[3, 5, 4]} intensity={1.8} />
        <directionalLight position={[-3, 2, -4]} intensity={0.5} />
        {from === 'below' && <directionalLight position={[3, -5, 4]} intensity={1.8} />}
        <PartsMesh parts={context} />
        <PreviewPiece parts={parts} model={model} camera={camera} />
        {lights.map((light, i) => (
          <pointLight
            key={i}
            position={light.position}
            color={light.color}
            intensity={light.intensity * PREVIEW_LIGHT}
            distance={light.range}
            decay={2}
          />
        ))}
        {ground !== undefined && <Ground y={ground} size={groundSize} />}
        {showDimensions && <DimensionLines lines={lines} />}
        <OrbitControls makeDefault enableDamping />
        <Framer bounds={bounds} view={view} resetRef={resetRef} />
        <DimensionLabelTracker lines={lines} layerRef={layerRef} />
        <PublishRest />
        <ReportScene />
      </Canvas>
      <div className="dimension-labels" ref={layerRef} hidden={!showDimensions}>
        {lines.slice(0, MAX_LABELS).map((line, i) => (
          <div key={i} className="dimension-label" style={{ visibility: 'hidden' }}>
            {line.label}
          </div>
        ))}
      </div>
    </>
  );
}
