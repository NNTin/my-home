import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree, type RootState } from '@react-three/fiber';
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { PCFShadowMap, type PerspectiveCamera } from 'three';
import { inScope, type Scope } from '../scope/scope';
import { distance, metres } from '../measure/measure';
import { MeasureRig, type MeasureRigProps } from '../measure/MeasureRig';
import type { HomeScene } from '../builder/buildHome';
import type { Vec2, Vec3 } from '../geom/types';
import { roofIndex, type RoomLabel, type Visibility } from '../builder/visibility';
import type { CompassMarker } from '../compass/compass';
import { CompassMarkers, CompassRose, CompassTracker } from '../compass/Compass';
import type { FurnitureToolbarProps } from '../overlay/FurnitureToolbar';
import { lampRooms, sceneEmitters } from '../lighting/lamps';
import { rigFor, type Backdrop, type RigView } from '../lighting/rig';
import { FrameGovernor } from '../quality/governor';
import { hudMeasureRequested } from '../routing/hudMeasureRequested';
import { PerfReadout } from '../quality/PerfReadout';
import { usePerfShown } from '../quality/perfSwitch';
import { perfView } from '../quality/perfReport';
import type { Quality } from '../quality/setting';
import { onCanvas } from './canvasEvent';
import { DPR, FrameLoop, NEAR, PHONE_DPR, useFrameControl } from './Frame';
import { FurnitureLayer, type FurnitureHandlers, type FurnitureView } from './FurnitureLayer';
import type { FrameRequest } from '../placements/focus';
import { ShellMeshes, type PieceHandlers } from './ShellMeshes';
import {
  PhotoMarkers,
  RequestGhosts,
  ViewpointRig,
  type PhotoMarkerView,
  type RequestGhostView,
  type Viewpoint,
} from './PhotoMarkers';
import { RoomOutline } from './RoomOutline';
import { RoomLabels, RoomLabelTracker } from './RoomLabels';
import { WalkRig, type WalkRigProps } from './WalkRig';

export interface SceneProps {
  scene: HomeScene;
  visibility?: Visibility | undefined;
  target: Vec3;
  furniture: FurnitureView[];
  handlers: FurnitureHandlers;
  northBearing: number;
  markers: CompassMarker[];
  lettersHidden?: boolean;
  labels: RoomLabel[];
  walk?: WalkRigProps | undefined;
  photoMarkers?: PhotoMarkerView[];
  onSelectPhoto?(id: string): void;
  requestGhosts?: RequestGhostView[];
  viewpoint?: Viewpoint | undefined;
  touch?: boolean;
  editable?: boolean;
  toolbar?: FurnitureToolbarProps | undefined;
  resetViewRef?: RefObject<(() => void) | undefined>;
  paused?: boolean;
  pieces?: PieceHandlers | undefined;
  roomOutline?: { outline: Vec2[]; y: number } | undefined;
  frame?: (FrameRequest & { key: number }) | undefined;
  quality?: Quality;
  onNotice?(message: string): void;
  planColours?: boolean;
  rigView?: RigView | undefined;
  backdrop?: Backdrop | undefined;
  stage?: ReactNode;
  onOrbit?: (() => void) | undefined;
  busy?: boolean;
  measure?: Omit<MeasureRigProps, 'labelRef'> | undefined;
}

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

export { PHONE_DPR };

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
  camera: { position: { set(x: number, y: number, z: number): void } },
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
  controls?.target.set(...target);
  controls?.update();
}

function ViewReset({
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
      resetOrbit(
        controls as unknown as OrbitReset | null,
        camera,
        initialCamera(bounds, size.width / size.height),
        [x, y, z],
      );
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
  resetOrbit(
    controls as unknown as OrbitReset | null,
    camera,
    [x + fx * d, y + fy * d, z + fz * d],
    frame.center,
  );
  invalidate();
  for (const ms of [100, 400, 1000]) scope.after(ms, () => invalidate());
}

function FrameView({ frame }: { frame: (FrameRequest & { key: number }) | undefined }) {
  const get = useThree((s) => s.get);
  const control = useFrameControl();
  const key = frame?.key;
  const apply = useEffectEvent((scope: Scope) => {
    if (!frame) return;
    applyFrame(get(), frame, scope);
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

const HudMeasureRig = lazy(async () => ({
  default: (await import('../hud-measure/hud-measure')).MeasureRig,
}));
const HudMeasurePage = lazy(async () => ({
  default: (await import('../hud-measure/hud-measure')).MeasurePage,
}));

export function Scene({
  scene,
  visibility,
  target,
  furniture,
  handlers,
  northBearing,
  markers,
  lettersHidden = false,
  labels,
  walk,
  photoMarkers = [],
  onSelectPhoto,
  requestGhosts = [],
  viewpoint,
  touch = false,
  editable = true,
  toolbar,
  resetViewRef,
  paused = false,
  pieces,
  roomOutline,
  frame,
  quality = 'fast',
  onNotice,
  planColours = false,
  rigView,
  backdrop,
  stage,
  onOrbit,
  busy = false,
  measure,
}: SceneProps) {
  const roseRef = useRef<HTMLElement>(null);
  const perfShown = usePerfShown();
  const labelsRef = useRef<HTMLDivElement>(null);
  const measureLabel = useRef<HTMLDivElement>(null);
  const northUpRef = useRef<() => void>(undefined);
  const held = useRef(false);
  const rose = useMemo(() => ({ ref: roseRef, northBearing }), [northBearing]);
  const eye = walk?.view === 'first' || viewpoint !== undefined || rigView?.kind === 'eye';
  const look = rigView?.kind === 'section' ? rigView.look : undefined;
  const rigKind = rigView?.kind ?? (eye ? 'eye' : 'free');
  const rig = useMemo(() => {
    const chosen = rigFor(
      rigKind === 'section' ? { kind: rigKind, look: look! } : { kind: rigKind },
    );
    return backdrop ? { ...chosen, backdrop } : chosen;
  }, [rigKind, look, backdrop]);
  const rooms = useMemo(() => lampRooms(scene), [scene]);
  const emitters = useMemo(() => sceneEmitters(furniture, rooms), [furniture, rooms]);
  const governor = useMemo(
    () =>
      new FrameGovernor(undefined, {
        stepDown: new URLSearchParams(window.location.search).get('stepdown') !== 'off',
      }),
    [],
  );
  useEffect(() => () => governor.dispose(), [governor]);
  const [hudMeasure] = useState(() => hudMeasureRequested(window.location.search));
  useEffect(() => governor.setSetting(quality), [governor, quality]);
  useEffect(() => {
    governor.setMoving('view', busy);
    return () => governor.setMoving('view', false);
  }, [governor, busy]);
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
    <>
      <Canvas
        camera={{ position: initialCamera(scene.bounds), fov: ORBIT_FOV, near: NEAR, far: 500 }}
        dpr={touch ? PHONE_DPR : DPR}
        frameloop="demand"
        gl={{ antialias: false }}
        shadows={{ type: PCFShadowMap }}
        onCreated={({ camera, size, gl }) => {
          camera.position.set(...initialCamera(scene.bounds, size.width / size.height));
          gl.info.autoReset = false;
        }}
        onPointerMissed={(e) => onCanvas(e) && handlers.onSelect(undefined)}
        style={{ touchAction: 'none' }}
      >
        <PauseFrames paused={paused} />
        <FrameLoop
          governor={governor}
          phone={touch}
          rig={rig}
          emitters={emitters}
          eye={eye}
          beautiful={quality !== 'fast'}
          onNotice={onNotice}
        >
          <ShellMeshes
            scene={scene}
            visibility={visibility}
            pieces={pieces}
            planColours={planColours}
          />
          <FurnitureLayer
            items={furniture}
            handlers={dragHandlers}
            touch={touch}
            toolbar={toolbar}
            editable={editable}
          />
          {roomOutline && <RoomOutline outline={roomOutline.outline} y={roomOutline.y} />}
          <CompassMarkers markers={markers} hidden={lettersHidden} />
          <RoomLabelTracker labels={labels} layerRef={labelsRef} />
          <OrbitControls
            makeDefault
            target={target}
            maxPolarAngle={Math.PI * 0.95}
            enabled={walk?.view !== 'first' && !viewpoint}
            onStart={() => {
              governor.setMoving('orbit', true);
              held.current = true;
            }}
            onChange={() => held.current && onOrbit?.()}
            onEnd={() => {
              governor.setMoving('orbit', false);
              held.current = false;
            }}
          />
          {walk && <WalkRig figure={walk.figure} view={walk.view} rose={rose} />}
          {viewpoint && <ViewpointRig viewpoint={viewpoint} rose={rose} />}
          <group userData={{ overlay: true }}>
            <PhotoMarkers
              markers={photoMarkers}
              touch={touch}
              onSelect={(id) => onSelectPhoto?.(id)}
            />
            <RequestGhosts ghosts={requestGhosts} />
          </group>
          {resetViewRef && (
            <ViewReset bounds={scene.bounds} target={target} resetRef={resetViewRef} />
          )}
          <FrameView frame={frame} />
          {stage}
          {measure && <MeasureRig {...measure} labelRef={measureLabel} />}
          <CompassTracker northBearing={northBearing} roseRef={roseRef} northUpRef={northUpRef} />
          {hudMeasure && (
            <Suspense fallback={null}>
              <HudMeasureRig governor={governor} />
            </Suspense>
          )}
        </FrameLoop>
      </Canvas>
      <RoomLabels labels={labels} layerRef={labelsRef} />
      {measure?.points.length === 2 && (
        <div className="room-labels">
          <div
            ref={measureLabel}
            className="room-label measure-label"
            style={{ visibility: 'hidden' }}
          >
            {metres(distance(measure.points[0]!, measure.points[1]!))}
          </div>
        </div>
      )}
      <CompassRose
        roseRef={roseRef}
        onNorthUp={() => northUpRef.current?.()}
        compact={touch}
        clear={!walk}
      />
      {hudMeasure && (
        <Suspense fallback={null}>
          <HudMeasurePage walking={walk?.view === 'first'} />
        </Suspense>
      )}
      {perfShown && (
        <PerfReadout
          governor={governor}
          phone={touch}
          view={() =>
            perfView({
              levels: scene.levels,
              maxLevelIndex: visibility?.maxLevelIndex ?? roofIndex(scene),
              ...(walk && { walk: { view: walk.view, levelId: walk.figure.current.levelId } }),
              viewpoint: viewpoint !== undefined,
            })
          }
        />
      )}
    </>
  );
}
