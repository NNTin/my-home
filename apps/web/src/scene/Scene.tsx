import type { Looks } from '../quality/viewLooks';
import type { HomeActor, SpotPlacement } from '@my-home/shared';
import type { WalkWorld } from '../walk/world';
import { lazy, Suspense, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { distance, metres } from '../measure/measure';
import { MeasureRig, type MeasureRigProps } from '../measure/MeasureRig';
import type { HomeScene } from '../builder/buildHome';
import type { Vec2, Vec3 } from '../geom/types';
import { roofIndex, type RoomLabel, type Visibility } from '../builder/visibility';
import type { CompassMarker } from '../compass/compass';
import { CompassMarkers, CompassRose, CompassTracker } from '../compass/Compass';
import type { FurnitureToolbarProps } from '../overlay/FurnitureToolbar';
import type { SceneTime } from '../lighting/sceneTime';
import type { Backdrop, RigView } from '../lighting/rig';
import { usePerfShown } from '../quality/perfSwitch';
import type { Quality } from '../quality/setting';
import { PHONE_DPR } from './Frame';
import type { FrameChunks } from './compileAhead';
import { useGraphics } from '../graphics/settings';
import type { FurnitureHandlers, FurnitureView } from './FurnitureLayer';
import { itemToolbar } from './ItemToolbar';
import type { FrameRequest } from '../placements/focus';
import type { PieceHandlers } from './ShellMeshes';
import {
  PhotoMarkers,
  RequestGhosts,
  type PhotoMarkerView,
  type RequestGhostView,
  type Viewpoint,
} from './PhotoMarkers';
import { ActorOverlay, ActorsInScene } from './ActorSlots';
import { PieceModelsInScene } from './PieceModelSlots';
import { LensOrFrustums } from './CameraFrustum';
import { AgentsInScene, type AgentStaff } from './AgentSlots';
import { LiveInScene, LiveOverlay, liveOf } from './LiveSlots';
import type { AgentNavInputs } from '../agents/live-agents';
import { RoomOutline } from './RoomOutline';
import { RoomLabels, RoomLabelTracker } from './RoomLabels';
import { FrameView, SceneCanvas, SceneOrbit, useFrameGovernor, ViewReset } from './SceneCanvas';
import { walkEye, WalkRig, type WalkRigProps } from './WalkRig';
import { useCalmCamera } from '../graphics/calm';
import { useDragMotion } from '../walk/useDragProbe';
import { useMeasurePages } from './measurePages';

const actorsOf = (moving: SceneProps['moving']) => ({
  actors: moving?.actors,
  world: moving?.world,
});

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
  looks?: Looks | undefined;
  lightsOff?: ReadonlySet<string> | undefined;
  rigView?: RigView | undefined;
  backdrop?: Backdrop | undefined;
  sceneTime?: SceneTime | undefined;
  stage?: ReactNode;
  onOrbit?: (() => void) | undefined;
  busy?: boolean;
  measure?: Omit<MeasureRigProps, 'labelRef'> | undefined;
  moving?:
    | {
        id: string;
        actors?: readonly HomeActor[] | undefined;
        agents?: AgentStaff | undefined;
        placements?: readonly (SpotPlacement & { elevation?: number | undefined })[];
        spots?: AgentNavInputs | undefined;
        world?: WalkWorld;
      }
    | undefined;
}

export { PHONE_DPR };
export {
  cornersDistance,
  distanceFor,
  extentDistance,
  frameDistance,
  initialCamera,
  resetOrbit,
  type OrbitReset,
} from './SceneCanvas';

const chunks: FrameChunks = {
  beautiful: () => import('../beautiful/render-beautiful'),
  later: () => import('./compile-later'),
};

const PerfReadout = lazy(async () => ({
  default: (await import('../panels/panels')).PerfReadout,
}));

export function Scene({
  scene,
  visibility: asked,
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
  looks,
  lightsOff,
  rigView,
  backdrop,
  sceneTime,
  stage,
  onOrbit,
  busy = false,
  measure,
  moving,
}: SceneProps) {
  const roseRef = useRef<HTMLElement>(null);
  const perfShown = usePerfShown();
  const labelsRef = useRef<HTMLDivElement>(null);
  const measureLabel = useRef<HTMLDivElement>(null);
  const northUpRef = useRef<() => void>(undefined);
  const rose = useMemo(() => ({ ref: roseRef, northBearing }), [northBearing]);
  const eye = walkEye(walk) || viewpoint !== undefined || rigView?.kind === 'eye';
  const graphics = useGraphics(touch);
  const calm = useCalmCamera();
  const governor = useFrameGovernor(quality, busy, graphics.stepDown);
  useDragMotion(governor);
  const measuring = useMeasurePages(scene, asked, governor, walk?.view === 'first');
  const visibility = measuring.visibility;
  return (
    <>
      <SceneCanvas
        scene={scene}
        visibility={visibility}
        furniture={furniture}
        handlers={handlers}
        governor={governor}
        rigView={rigView}
        backdrop={backdrop}
        sceneTime={sceneTime}
        northBearing={northBearing}
        eye={eye}
        touch={touch}
        editable={editable}
        toolbar={itemToolbar(toolbar)}
        paused={paused}
        pieces={pieces}
        quality={quality}
        onNotice={onNotice}
        looks={looks}
        lightsOff={lightsOff}
        chunks={chunks}
        graphics={graphics}
      >
        {roomOutline && <RoomOutline outline={roomOutline.outline} y={roomOutline.y} />}
        <CompassMarkers markers={markers} hidden={lettersHidden} />
        <RoomLabelTracker labels={labels} layerRef={labelsRef} />
        <SceneOrbit
          target={target}
          enabled={walk?.view !== 'first' && !viewpoint}
          governor={governor}
          onOrbit={onOrbit}
          calm={calm}
        />
        {walk && <WalkRig {...walk} rose={rose} />}
        <LiveInScene
          {...liveOf(moving, walk)}
          scene={scene}
          visibility={visibility}
          frame={governor}
        />
        <ActorsInScene {...actorsOf(moving)} scene={scene} visibility={visibility} />
        <PieceModelsInScene items={furniture} />
        <AgentsInScene staff={moving?.agents} levels={scene.levels} visibility={visibility} />
        <LensOrFrustums viewpoint={viewpoint} rose={rose} items={furniture} />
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
        {measuring.rigs}
      </SceneCanvas>
      <RoomLabels labels={labels} layerRef={labelsRef} />
      <LiveOverlay />
      <ActorOverlay />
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
      {measuring.pages}
      {perfShown && (
        <Suspense fallback={null}>
          <PerfReadout
            governor={governor}
            phone={touch}
            source={() => ({
              levels: scene.levels,
              maxLevelIndex: visibility?.maxLevelIndex ?? roofIndex(scene),
              ...(walk && { walk: { view: walk.view, levelId: walk.figure.current.levelId } }),
              viewpoint: viewpoint !== undefined,
            })}
          />
        </Suspense>
      )}
    </>
  );
}
