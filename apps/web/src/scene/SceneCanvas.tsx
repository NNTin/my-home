import { OrbitControls } from '@react-three/drei';
import { useLapse } from '../lighting/timeLapse';
import { useThree, type RootState } from '@react-three/fiber';
import { Canvas } from '../controls/Canvas';
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Graphics } from '../graphics/settings';
import { BasicShadowMap, PCFShadowMap, type PerspectiveCamera } from 'three';
import type { HomeScene } from '../builder/buildHome';
import { orbitControls, useTimedDamping } from '../controls/orbit';
import type { Visibility } from '../builder/visibility';
import type { Vec3 } from '../geom/types';
import { lampRooms, lampsShown, roomsSwitchedOn, sceneEmitters } from '../lighting/lamps';
import { LampHalos } from './LampHalos';
import { lightOptions } from '../lighting/sceneLights';
import { furnished, sunInterior } from '../lighting/sunInterior';
import type { SceneTime } from '../lighting/sceneTime';
import { rigFor, withSceneTime, type Backdrop, type RigView } from '../lighting/rig';
import type { FrameRequest } from '../placements/focus';
import { setViewCentre } from '../placements/viewCentre';
import { FrameGovernor } from '../quality/governor';
import type { Quality } from '../quality/setting';
import { inScope, type Scope } from '../scope/scope';
import { onCanvas } from './canvasEvent';
import { DPR, FrameLoop, NEAR, PHONE_DPR, useFrameControl, type BeautifulChunk } from './Frame';
import { type FurnitureHandlers, type FurnitureView, type ItemToolbarSlot } from './FurnitureLayer';
import { PlacedFurniture } from './PlacedFurniture';
import { PLAIN_LOOKS, type Looks } from '../quality/viewLooks';
import { ShellMeshes, type PieceHandlers } from './ShellMeshes';
import { useOrbitHeld } from './orbitHold';

function PauseFrames({ paused }: { paused: boolean }) {
  const get = useThree((state) => state.get);
  useEffect(() => {
    if (!paused) return;
    const { frameloop, setFrameloop } = get();
    setFrameloop('never');
    return () => setFrameloop(frameloop);
  }, [paused, get]);
  return null;
}

export function initialCamera(bounds: HomeScene['bounds'], aspect = 1): Vec3 {
  const [minX, , minZ] = bounds.min;
  const [maxX, maxY, maxZ] = bounds.max;
  const back = Number.isFinite(aspect) && aspect > 0 ? Math.max(1, 1 / aspect) : 1;
  const size = Math.max(maxX - minX, maxZ - minZ, 1) * back;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  return [cx + size * 0.55, maxY + size * 0.45, cz + size * 0.75];
}

const ORBIT_FOV = 45;

function setFov(camera: RootState['camera'], fov: number) {
  const c = camera as PerspectiveCamera;
  if (c.fov === fov) return;
  c.fov = fov;
  c.updateProjectionMatrix();
}

export interface OrbitReset {
  enableDamping: boolean;
  target: { set(x: number, y: number, z: number): void };
  update(): boolean | void;
}

export function resetOrbit(
  controls: OrbitReset | null,
  camera: {
    position: { set(x: number, y: number, z: number): void };
    lookAt?(x: number, y: number, z: number): void;
  },
  position: Vec3,
  target: Vec3,
) {
  if (controls) {
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
  }
  camera.position.set(...position);
  if (!controls) camera.lookAt?.(...target);
  controls?.target.set(...target);
  controls?.update();
}

export function ViewReset({
  bounds,
  target,
  resetRef,
}: {
  bounds: HomeScene['bounds'];
  target: Vec3;
  resetRef: RefObject<(() => void) | undefined>;
}) {
  const get = useThree((s) => s.get);
  const [x, y, z] = target;
  useEffect(() => {
    resetRef.current = () => {
      const { camera, size, controls } = get();
      setFov(camera, ORBIT_FOV);
      resetOrbit(orbitControls(controls), camera, initialCamera(bounds, size.width / size.height), [
        x,
        y,
        z,
      ]);
    };
    return () => {
      resetRef.current = undefined;
    };
  }, [get, bounds, x, y, z, resetRef]);
  return null;
}

const FRAME_MARGIN = 1.4;
const MIN_FRAME_DISTANCE = 2.5;

export function frameDistance(radius: number, fovDegrees: number, aspect: number): number {
  const half = (fovDegrees * Math.PI) / 360;
  const narrow = aspect > 0 && aspect < 1 ? Math.atan(Math.tan(half) * aspect) : half;
  return Math.max(MIN_FRAME_DISTANCE, (radius / Math.sin(narrow)) * FRAME_MARGIN);
}

export function extentDistance(
  [across, up]: [number, number],
  fovDegrees: number,
  aspect: number,
): number {
  const tan = Math.tan((fovDegrees * Math.PI) / 360);
  return Math.max(up / tan, across / (tan * (aspect > 0 ? aspect : 1))) * EXTENT_MARGIN;
}
const EXTENT_MARGIN = 1.06;

export function cornersDistance(
  corners: readonly Vec3[],
  [fx, fy, fz]: Vec3,
  fovDegrees: number,
  aspect: number,
): number {
  const tan = Math.tan((fovDegrees * Math.PI) / 360);
  const wide = tan * (aspect > 0 ? aspect : 1);
  const flat = Math.hypot(fx, fz) || 1;
  const [rx, rz] = [fz / flat, -fx / flat];
  const [ux, uy, uz] = [-fy * rz, fz * rx - fx * rz, fy * rx];
  return corners.reduce((d, [x, y, z]) => {
    const across = Math.abs(x * rx + z * rz);
    const up = Math.abs(x * ux + y * uy + z * uz);
    return Math.max(d, x * fx + y * fy + z * fz + Math.max(across / wide, up / tan));
  }, MIN_FRAME_DISTANCE);
}

export const distanceFor = (frame: FrameRequest, fov: number, aspect: number): number =>
  frame.distance ??
  (frame.corners
    ? cornersDistance(frame.corners, frame.from, fov, aspect)
    : frame.extent
      ? extentDistance(frame.extent, fov, aspect)
      : frameDistance(frame.radius, fov, aspect));

function applyFrame(state: RootState, frame: FrameRequest, scope: Scope) {
  const { camera, size, controls, invalidate } = state;
  if (frame.fov !== undefined) setFov(camera, frame.fov);
  const fov = (camera as PerspectiveCamera).fov ?? ORBIT_FOV;
  const aspect = size.width / size.height;
  const d = distanceFor(frame, fov, aspect);
  const [x, y, z] = frame.center;
  const [fx, fy, fz] = frame.from;
  resetOrbit(orbitControls(controls), camera, [x + fx * d, y + fy * d, z + fz * d], frame.center);
  invalidate();
  for (const ms of [100, 400, 1000]) scope.after(ms, () => invalidate());
}

export function FrameView({
  frame,
  onApplied,
}: {
  frame: (FrameRequest & { key: number }) | undefined;
  onApplied?: (key: number) => void;
}) {
  const get = useThree((s) => s.get);
  const control = useFrameControl();
  const key = frame?.key;
  const apply = useEffectEvent((scope: Scope) => {
    if (!frame) return;
    applyFrame(get(), frame, scope);
    onApplied?.(frame.key);
    control?.cameraJumped();
  });
  useEffect(() => {
    if (key === undefined) return;
    return inScope((scope) => {
      if (get().controls) return apply(scope);
      scope.frame(() => apply(scope));
    });
  }, [get, key]);
  return null;
}

export function useFrameGovernor(quality: Quality, busy: boolean, stepDown = true): FrameGovernor {
  const [governor] = useState(() => new FrameGovernor(undefined, { stepDown }));
  useEffect(() => () => governor.dispose(), [governor]);
  useEffect(() => governor.setStepDown(stepDown), [governor, stepDown]);
  useEffect(() => governor.setSetting(quality), [governor, quality]);
  useEffect(() => {
    governor.setMoving('view', busy);
    return () => governor.setMoving('view', false);
  }, [governor, busy]);
  const lapse = useLapse();
  useEffect(() => {
    if (lapse === undefined) return;
    governor.setMoving('lapse', true);
    return () => governor.setMoving('lapse', false);
  }, [governor, lapse]);
  return governor;
}

export function SceneOrbit({
  target,
  enabled = true,
  governor,
  onOrbit,
  calm = false,
}: {
  target: Vec3;
  enabled?: boolean;
  governor: FrameGovernor;
  onOrbit?: (() => void) | undefined;
  calm?: boolean;
}) {
  const held = useRef(false);
  const holding = useOrbitHeld();
  useTimedDamping();
  return (
    <OrbitControls
      makeDefault
      enableDamping={!calm}
      target={target}
      maxPolarAngle={Math.PI * 0.95}
      enabled={enabled && !holding}
      onStart={() => {
        governor.setMoving('orbit', true);
        held.current = true;
      }}
      onChange={(event) => {
        setViewCentre(event?.target.target.toArray());
        if (held.current) onOrbit?.();
      }}
      onEnd={() => {
        governor.setMoving('orbit', false);
        held.current = false;
      }}
    />
  );
}

const ALL_LIT: ReadonlySet<string> = new Set();

const POWER = {
  auto: 'default',
  performance: 'high-performance',
  battery: 'low-power',
} as const satisfies Record<Graphics['gpu'], WebGLPowerPreference>;

export const pixelRatio = (choice: Graphics['pixelRatio']): [number, number] =>
  choice === 'screen' ? [1, Math.max(1, window.devicePixelRatio || 1)] : [1, Number(choice)];

export interface SceneCanvasProps {
  scene: HomeScene;
  visibility?: Visibility | undefined;
  furniture: FurnitureView[];
  handlers: FurnitureHandlers;
  governor: FrameGovernor;
  rigView?: RigView | undefined;
  backdrop?: Backdrop | undefined;
  sceneTime?: SceneTime | undefined;
  northBearing?: number;
  eye?: boolean;
  touch?: boolean;
  editable?: boolean;
  toolbar?: ItemToolbarSlot | undefined;
  paused?: boolean;
  pieces?: PieceHandlers | undefined;
  quality?: Quality;
  onNotice?: ((message: string) => void) | undefined;
  looks?: Looks | undefined;
  lightsOff?: ReadonlySet<string> | undefined;
  beautifulChunk?: BeautifulChunk | undefined;
  touchAction?: 'none' | 'pan-y';
  graphics?: Graphics | undefined;
  children?: ReactNode;
}

export function SceneCanvas({
  scene,
  visibility,
  furniture,
  handlers,
  governor,
  rigView,
  backdrop,
  sceneTime,
  northBearing = 0,
  eye = false,
  touch = false,
  editable = true,
  toolbar,
  paused = false,
  pieces,
  quality = 'fast',
  onNotice,
  looks = PLAIN_LOOKS,
  lightsOff = ALL_LIT,
  beautifulChunk,
  touchAction = 'none',
  graphics,
  children,
}: SceneCanvasProps) {
  const [powerPreference] = useState(() => POWER[graphics?.gpu ?? 'auto']);
  const dpr = graphics ? pixelRatio(graphics.pixelRatio) : touch ? PHONE_DPR : DPR;
  const look = rigView?.kind === 'section' ? rigView.look : undefined;
  const rigKind = rigView?.kind ?? (eye ? 'eye' : 'free');
  const rig = useMemo(() => {
    const chosen = rigFor(
      rigKind === 'section' ? { kind: rigKind, look: look! } : { kind: rigKind },
    );
    const base = backdrop ? { ...chosen, backdrop } : chosen;
    return sceneTime ? withSceneTime(base, sceneTime, northBearing) : base;
  }, [rigKind, look, backdrop, sceneTime, northBearing]);
  const rooms = useMemo(() => lampRooms(scene), [scene]);
  const shell = useMemo(() => sunInterior(scene), [scene]);
  const interior = useMemo(() => furnished(shell, furniture), [shell, furniture]);
  const contact = graphics ? lightOptions(graphics).contactHardening : false;
  const emitters = useMemo(
    () => roomsSwitchedOn(sceneEmitters(furniture, rooms), lightsOff),
    [furniture, rooms, lightsOff],
  );
  const shownFurniture = useMemo(
    () => lampsShown(furniture, rooms, lightsOff),
    [furniture, rooms, lightsOff],
  );
  const dragHandlers = useMemo(
    (): FurnitureHandlers => ({
      ...handlers,
      onMoveStart(id) {
        governor.setMoving('drag', true);
        handlers.onMoveStart(id);
      },
      onRotateStart(id) {
        governor.setMoving('drag', true);
        handlers.onRotateStart(id);
      },
      onDragEnd() {
        governor.setMoving('drag', false);
        handlers.onDragEnd();
      },
    }),
    [handlers, governor],
  );
  return (
    <Canvas
      camera={{ position: initialCamera(scene.bounds), fov: ORBIT_FOV, near: NEAR, far: 500 }}
      dpr={dpr}
      frameloop="demand"
      gl={{ antialias: false, powerPreference }}
      shadows={{ type: contact ? BasicShadowMap : PCFShadowMap }}
      onCreated={({ camera, size, gl }) => {
        camera.position.set(...initialCamera(scene.bounds, size.width / size.height));
        gl.info.autoReset = false;
        gl.debug.checkShaderErrors = import.meta.env.DEV;
      }}
      onPointerMissed={(e) => onCanvas(e) && handlers.onSelect(undefined)}
      style={{ touchAction }}
    >
      <PauseFrames paused={paused} />
      <FrameLoop
        governor={governor}
        phone={touch}
        rig={rig}
        emitters={emitters}
        eye={eye}
        interior={interior}
        beautiful={quality !== 'fast'}
        beautifulChunk={beautifulChunk}
        onNotice={onNotice}
        graphics={graphics}
      >
        <ShellMeshes
          scene={scene}
          visibility={visibility}
          pieces={pieces}
          planColours={looks.planColours}
        />
        <PlacedFurniture
          items={shownFurniture}
          ceilingLights={looks.ceilingLights}
          handlers={dragHandlers}
          touch={touch}
          toolbar={toolbar}
          editable={editable}
        />
        <LampHalos emitters={emitters} graphics={graphics} />
        {children}
      </FrameLoop>
    </Canvas>
  );
}
