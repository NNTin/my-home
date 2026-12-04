import { inScope } from './scope/scope';
import {
  catalog,
  effectiveParams,
  magneticDeclinationOf,
  mountingsFor,
  northBearingOf,
  planRoomAt,
  type HomeModel,
  type PlacementMounting,
  type HomeSummary,
  type PhotoPose,
  type PhotoRequest,
} from '@my-home/shared';
import { SkNotice } from './hud/SkToast';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  useEffectEvent,
} from 'react';
import { homeSettingsApi, photosApi } from './api';
import {
  buildHome,
  groundAt,
  type HomeScene,
  type LevelInfo,
  type RoomFloorDescriptor,
} from './builder/buildHome';
import type { Vec2, Vec3 } from './geom/types';
import { furniture as furnitureTypes, UNKNOWN_SIZE } from './catalog/furniture';
import { compassMarkers } from './compass/compass';
import {
  defaultVisibility,
  roofIndex,
  roomLabels,
  visibleScene,
  type Visibility,
} from './builder/visibility';
import { groupShown, scenePieceDraws } from './builder/drawList';
import { canRedo, canUndo } from './editor/editorState';
import { elevationOfItem, mountingOfItem, type EditorItem } from './editor/item';
import {
  collisions,
  createContext,
  createItem,
  defaultSettings,
  duplicateItem,
  hasIssues,
  issuesOf,
  mountHeightOf,
  loosePose,
  moveItem,
  movePiece,
  positionOf,
  relocateItem,
  rotateItem,
  setElevation,
  setMounting,
  setRotation,
  turnPiece,
  typeOf,
  worldFootprints,
  type EditorSettings,
  type Operation,
} from './editor/operations';
import { chordOf, keptByTarget, type ActionId } from './keys/actions';
import { boundAction, hint, useBindings } from './keys/bindings';
import { rotationFromDrag } from './editor/snapping';
import { EditBadge } from './editMode/EditToggle';
import { useEditMode } from './editMode/editMode';
import { HudCorners, type Surface } from './overlay/HudCorners';
import { SelectionLabel } from './overlay/SelectionLabel';
import { SkIconButton } from './hud/SkIconButton';
import { Minimap } from './walk/Minimap';
import { focusOnRoom, openingSides, roomFloorAt } from './placements/rooms';
import {
  FurniturePanel,
  type FlaggedItem,
  type PieceInfo,
  type RoomInfo,
  lightOf,
  type SelectedInfo,
} from './overlay/FurniturePanel';
import { PieceToolbar, type FurnitureToolbarProps } from './overlay/FurnitureToolbar';
import { Hints } from './overlay/Hints';
import { Sheet, sheetSize, type SheetSnap } from './overlay/Sheet';
import { StageTools } from './overlay/StageTools';
import { EditActions } from './overlay/EditActions';
import { ToolsMenu } from './overlay/ToolsMenu';
import { TopBar } from './overlay/TopBar';
import { useKeyboardViewport } from './overlay/useKeyboardViewport';
import { useLayoutMode } from './hud/useLayoutMode';
import { ViewPanel } from './overlay/ViewPanel';
import { backdropRequested, rigFor, type Backdrop } from './lighting/rig';
import { clockText, solarDirection } from './lighting/sceneTime';
import { useSceneTime } from './lighting/useSceneTime';
import { SceneClock } from './overlay/SceneClock';
import { filterPhotos, NO_FILTERS } from './photos/filters';
import { usePlanColours } from './quality/planColours';
import { useQuality } from './quality/setting';
import {
  focusVisibility,
  frameFor,
  piecePageHref,
  scenePieces,
  type FrameRequest,
} from './placements/focus';
import { useOpeningOverrides } from './placements/useOpeningOverrides';
import { usePlacements, useVisibleAgain } from './placements/usePlacements';
import { aspectOf, fovHOf, frustumCorners } from './photos/frustum';
import type { OverlaySettings, PhotosTab } from './photos-panel/PhotosPanel';
import { openRequests } from './photos/requests';
import { useGeneratedImages } from './photos/useGeneratedImages';
import { usePhotos } from './photos/usePhotos';
import type { FurnitureHandlers } from './scene/FurnitureLayer';
import { furnitureViews } from './scene/furnitureViews';
import type { PhotoMarkerView, RequestGhostView, Viewpoint } from './scene/PhotoMarkers';
import { Scene } from './scene/Scene';
import type { SaveImage, ViewCamera } from './views/ImageExport';
import type { NamedView } from './views/named';
import { calibrationTargets } from './walk/calibration';
import type { Figure } from './walk/figure';
import { useWalk } from './walk/useWalk';
import { saveHomeDeclination } from './walk/declination';
import { WalkHud, type DeclinationSource, type WalkView } from './walk/WalkHud';
import { loadWalkSession } from './walk/walkSession';
import { groundLevelId, minimapLevels } from './walk/minimap';
import { buildWalkWorld, placeAt, standAt, startPose, type FurnitureBlocker } from './walk/world';
import { loadingProgress } from './loading/loading';
import { MeasureBar } from './measure/MeasureBar';
import { NO_MEASUREMENT, withPoint, type Measurement } from './measure/measure';

const shownLevels = (scene: HomeScene, v: Visibility) =>
  scene.levels.filter((l) => l.index <= v.maxLevelIndex && !v.hiddenLevels.includes(l.id));

export const currentLevel = (scene: HomeScene, v: Visibility): LevelInfo | undefined =>
  shownLevels(scene, v).at(-1) ?? scene.levels[0];

export function orbitTarget(scene: HomeScene, v: Visibility): Vec3 {
  const top = currentLevel(scene, v);
  const { min, max } = scene.bounds;
  return [(min[0] + max[0]) / 2, top ? top.elevation + top.height / 2 : 0, (min[2] + max[2]) / 2];
}

export function walkVisibility(
  scene: HomeScene,
  v: Visibility,
  view: WalkView,
  levelId: string | undefined,
): Visibility {
  const level = scene.levels.find((l) => l.id === levelId);
  const whole = { ...v, maxLevelIndex: roofIndex(scene), hiddenLevels: [] };
  if (view === 'first') return { ...whole, hiddenApartments: [], showRoomNames: false };
  return level ? { ...whole, maxLevelIndex: level.index } : whole;
}

function initialFocus(): string | undefined {
  return new URLSearchParams(window.location.search).get('focus') ?? undefined;
}

const catalogTypeName = (typeId: string) => catalog.get(typeId)?.name ?? typeId;

const ignoredParams = (item: EditorItem) => {
  const type = catalog.get(item.typeId);
  return type ? effectiveParams(type, item.params).ignored : [];
};

const panels = () => import('./panels/panels');
const AddFurniturePanel = lazy(async () => ({ default: (await panels()).AddFurniturePanel }));
const ConnectAiPanel = lazy(async () => ({ default: (await panels()).ConnectAiPanel }));

type Views = typeof import('./views/render-views');
type Photos = typeof import('./photos-panel/PhotosPanel');
const NONE: never[] = [];

const HIGHLIGHT_MS = 2000;

function initialWalk(): WalkView | undefined {
  const value = new URLSearchParams(window.location.search).get('walk');
  if (value === null) return undefined;
  return value === 'third' ? 'third' : 'first';
}

export type PanelId = 'view' | 'furniture' | 'photos' | 'requests';

const PANELS: PanelId[] = ['view', 'furniture', 'photos', 'requests'];
const SNAPS: SheetSnap[] = ['collapsed', 'half', 'full'];

function initialPanel(): { panel: PanelId | undefined; snap: SheetSnap } {
  const params = new URLSearchParams(window.location.search);
  const panel = PANELS.find((p) => p === params.get('panel'));
  const snap = SNAPS.find((s) => s === params.get('sheet'));
  return { panel, snap: snap ?? (panel ? 'half' : 'collapsed') };
}

const VIEW_CONE_LENGTH = 1.2;

const newId = () => `new-${crypto.randomUUID()}`;

interface Props {
  model: HomeModel;
  homes: HomeSummary[];
  onSelectHome(id: string): void;
}

export function Viewer({ model, homes, onSelectHome }: Props) {
  const visibleAgain = useVisibleAgain();
  const overrides = useOpeningOverrides(model.id, visibleAgain);
  const scene = useMemo(() => buildHome(model, overrides), [model, overrides]);
  const [chosenVisibility, setVisibility] = useState(() => defaultVisibility(scene));
  const [showCompassLetters, setShowCompassLetters] = useState(false);
  const [lightsOff, setLightsOff] = useState<ReadonlySet<string>>(() => new Set());
  const switchLights = (roomId: string, on: boolean) =>
    setLightsOff((off) => {
      if (off.has(roomId) !== on) return off;
      const next = new Set(off);
      if (on) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  const setRoomNames = (on: boolean) => setVisibility((v) => ({ ...v, showRoomNames: on }));
  const [restored, setRestored] = useState(() => loadWalkSession(model.id));
  const [walkView, setWalkView] = useState<WalkView | undefined>(
    () => restored?.view ?? initialWalk(),
  );
  const leaveWalk = () => {
    setWalkView(undefined);
    setRestored(undefined);
  };
  const [views, setViews] = useState<Views>();
  const [view, setView] = useState<{ view: NamedView; on: boolean; before: Visibility }>();
  const [viewAsked, setViewAsked] = useState(
    () => new URLSearchParams(window.location.search).get('view') !== null,
  );
  const saveImage = useRef<SaveImage | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const viewCamera = useRef<ViewCamera | undefined>(undefined);
  const saveRender = useRef<SaveImage | undefined>(undefined);
  const [chosenBackdrop, setBackdrop] = useState<Backdrop | undefined>(() =>
    backdropRequested(window.location.search),
  );
  useEffect(
    () =>
      inScope(async (scope) => {
        let chunk;
        try {
          chunk = await import('./views/render-views');
        } catch {
          if (!scope.ended) setViewAsked(false);
        }
        if (chunk && !scope.ended) setViews(chunk);
        loadingProgress('views');
      }),
    [],
  );
  const [photosChunk, setPhotosChunk] = useState<Photos>();
  useEffect(
    () =>
      inScope(async (scope) => {
        let chunk;
        try {
          chunk = await import('./photos-panel/PhotosPanel');
        } catch {
          return;
        }
        if (!scope.ended) setPhotosChunk(chunk);
      }),
    [],
  );
  const [cameraOpen, setCameraOpen] = useState(false);
  const photos = usePhotos(model.id);
  const generated = useGeneratedImages(model.id, photos.reload);
  const layout = useLayoutMode();
  const mobile = layout !== 'desktop';
  useBindings();
  const [quality, setQuality] = useQuality(mobile);
  const [planColours, setPlanColours] = usePlanColours();
  useKeyboardViewport(mobile);
  const resetView = useRef<(() => void) | undefined>(undefined);
  const [initial] = useState(initialPanel);
  const [photosOpen, setPhotosOpen] = useState(
    initial.panel === 'photos' || initial.panel === 'requests',
  );
  const [photosTab, setPhotosTab] = useState<PhotosTab>(
    initial.panel === 'requests' ? 'requests' : 'photos',
  );
  const [plainPanel, setPlainPanel] = useState<'view' | 'furniture'>(
    initial.panel === 'furniture' ? 'furniture' : 'view',
  );
  const [snap, setSnap] = useState<SheetSnap>(initial.snap);
  const [phoneFurniture, setPhoneFurniture] = useState<'add' | 'inspector'>();
  const [surface, setSurface] = useState<Surface | undefined>(
    initial.panel === 'view' ? 'views' : initial.panel === 'furniture' ? 'furniture' : undefined,
  );
  const [phoneTools, setPhoneTools] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [phoneClock, setPhoneClock] = useState(false);
  const [scrubbingClock, setScrubbingClock] = useState(false);
  const sceneClock = useSceneTime();
  const [levelOpen, setLevelOpen] = useState(false);
  const [helpAsked, setHelpAsked] = useState(0);
  const [phoneMap, setPhoneMap] = useState(false);
  const [photoFilters, setPhotoFilters] = useState(NO_FILTERS);
  const [photoId, setPhotoId] = useState<string>();
  const [viewingPhoto, setViewingPhoto] = useState(false);
  const [overlay, setOverlay] = useState<OverlaySettings>({ on: false, opacity: 0.5 });
  const [chosenRequest, setChosenRequest] = useState<string>();
  const closePhotos = () => {
    setPhotosOpen(false);
    setViewingPhoto(false);
  };
  const panel: PanelId = photosOpen
    ? photosTab === 'requests'
      ? 'requests'
      : 'photos'
    : plainPanel;
  const showPanel = (id: PanelId) => {
    setLevelOpen(false);
    setPhoneFurniture(undefined);
    if (id === 'view' || id === 'furniture') {
      closePhotos();
      setPlainPanel(id);
    } else {
      setPhotosOpen(true);
      setPhotosTab(id);
    }
  };
  const northBearing = northBearingOf(model.building);
  const markers = useMemo(
    () =>
      compassMarkers(
        model.building.footprint.map((p): Vec2 => [p.x.value, p.z.value]),
        model.terrain.groundElevation.value,
        northBearing,
      ),
    [model, northBearing],
  );

  const placements = usePlacements(model.id, visibleAgain);
  const { editor, dispatch } = placements;
  const [editing] = useEditMode();
  useEffect(() => {
    if (!editing) dispatch({ type: 'dragCancel' });
  }, [editing, dispatch]);
  const [settings, setSettings] = useState<EditorSettings>(defaultSettings);
  const ctx = useMemo(() => createContext(model, furnitureTypes, settings), [model, settings]);

  const { items } = editor;

  const world = useMemo(() => {
    const blockers = items.flatMap((item): FurnitureBlocker[] => {
      const type = typeOf(ctx, item);
      const level = ctx.plans.get(item.levelId);
      if (!level || mountingOfItem(item) !== 'floor' || type?.open) return [];
      const ground = type?.outdoor
        ? groundAt(scene.terrain, [item.position.x, item.position.z], level.elevation) -
          level.elevation
        : 0;
      return worldFootprints(ctx, item).map((polygon) => ({
        levelId: item.levelId,
        polygon,
        height: (type?.size ?? UNKNOWN_SIZE).height,
        bottom: ground + elevationOfItem(item),
      }));
    });
    return buildWalkWorld(model, scene, blockers);
  }, [model, scene, ctx, items]);
  const startOfTheWalk = () => {
    const back = restored && (restored.pending?.figure ?? restored.figure);
    if (back) return back;
    const pose = startPose(model, world) ?? { x: 0, z: 0, y: 0, yaw: 0 };
    return { ...pose, pitch: 0 };
  };
  const [started, setStarted] = useState(() => ({ model, figure: startOfTheWalk() }));
  let start = started.figure;
  if (started.model !== model) {
    start = startOfTheWalk();
    setStarted({ model, figure: start });
  }
  const walking = walkView !== undefined;
  const walk = useWalk(world, start, walking);
  const [declination, setDeclination] = useState(() => magneticDeclinationOf(model.building));
  const saveDeclination = async (degrees: number, source: DeclinationSource) =>
    setDeclination(await saveHomeDeclination(homeSettingsApi, model.id, degrees, source));
  const targetsFor = (figure: Figure) => {
    const figurePlan = figure.levelId === undefined ? undefined : ctx.plans.get(figure.levelId);
    const room = figurePlan && planRoomAt(figurePlan, [figure.x, figure.z]);
    return calibrationTargets(model, figure.levelId, [figure.x, figure.z], room?.outline);
  };
  const figureLevel = scene.levels.find((l) => l.id === walk.levelId);
  const describeFigure = (figure: Figure) => {
    const on = scene.levels.find((l) => l.id === figure.levelId);
    const figurePlan = on && ctx.plans.get(on.id);
    const room = figurePlan && planRoomAt(figurePlan, [figure.x, figure.z]);
    return [room?.name, on?.name].filter(Boolean).join(' · ');
  };

  const roomIdOf = (figure: Figure) => {
    const figurePlan = figure.levelId === undefined ? undefined : ctx.plans.get(figure.levelId);
    return figurePlan && planRoomAt(figurePlan, [figure.x, figure.z])?.id;
  };

  const photo = photos.photos.find((p) => p.id === photoId);
  const viewedPhoto = !walking && viewingPhoto ? photo : undefined;
  const [draftPose, setDraftPose] = useState<PhotoPose>();
  const viewed = viewedPhoto && (draftPose ? { ...viewedPhoto, pose: draftPose } : viewedPhoto);
  const viewKey =
    viewed &&
    JSON.stringify({
      pose: viewed.pose,
      roll: viewed.poseRoll,
      fovH: fovHOf(viewed),
      aspect: aspectOf(viewed),
    });
  const viewpoint = useMemo(
    () => (viewKey === undefined ? undefined : (JSON.parse(viewKey) as Viewpoint)),
    [viewKey],
  );

  const presented = walkView || viewedPhoto ? undefined : view;
  const visibility = useMemo(() => {
    if (walkView) return walkVisibility(scene, chosenVisibility, walkView, figureLevel?.id);
    if (viewedPhoto) return walkVisibility(scene, chosenVisibility, 'first', undefined);
    return chosenVisibility;
  }, [scene, chosenVisibility, walkView, figureLevel?.id, viewedPhoto]);
  const labels = useMemo(() => roomLabels(scene, visibility), [scene, visibility]);

  const markersShown = !viewed && (walkView === 'third' || (!walking && photosOpen));
  const photoMarkers = useMemo((): PhotoMarkerView[] => {
    if (!markersShown) return [];
    const levels = new Set(shownLevels(scene, visibility).map((l) => l.id));
    return filterPhotos(photos.photos, photoFilters)
      .filter((p) => p.levelId === null || levels.has(p.levelId))
      .map((p) => ({
        id: p.id,
        position: [p.pose.position.x, p.pose.position.y, p.pose.position.z],
        corners: frustumCorners(p.pose, fovHOf(p), aspectOf(p), VIEW_CONE_LENGTH, p.poseRoll),
        selected: p.id === photoId,
        measured: p.sensors?.source === 'sensor',
      }));
  }, [markersShown, scene, visibility, photos.photos, photoFilters, photoId]);

  const requestSpot = (request: PhotoRequest) => {
    if (!request.position) return undefined;
    const on = scene.levels.find((l) => l.id === request.levelId);
    const point: [number, number] = [request.position.x, request.position.z];
    return placeAt(world, point, on?.elevation ?? 0);
  };
  const waiting = new Set(openRequests(photos.requests).map((r) => r.id));
  const requestGhosts = walking
    ? photos.requests.flatMap((request): RequestGhostView[] => {
        const spot = waiting.has(request.id) ? requestSpot(request) : undefined;
        return spot
          ? [
              {
                id: request.id,
                position: [spot.x, spot.y, spot.z],
                yaw: request.yaw,
                active: request.id === chosenRequest,
              },
            ]
          : [];
      })
    : [];

  const ground = useMemo(
    () => groundLevelId(scene, model.terrain.groundElevation.value),
    [scene, model],
  );
  const mapLevels = useMemo(() => minimapLevels(scene, ctx.plans, ground), [scene, ctx, ground]);
  const mapPhotos = useMemo(
    () =>
      walking
        ? photos.photos.map((p) => ({
            id: p.id,
            x: p.pose.position.x,
            z: p.pose.position.z,
            yaw: p.pose.yaw,
            levelId: p.levelId ?? undefined,
          }))
        : [],
    [walking, photos.photos],
  );
  const placeFromMap = (point: [number, number], levelId: string) => {
    const on = scene.levels.find((l) => l.id === levelId);
    const spot = standAt(world, point, on?.elevation ?? 0);
    if (!spot) return false;
    const { yaw, pitch } = walk.figureRef.current;
    walk.place({ ...spot, yaw, pitch });
    return true;
  };

  const level = currentLevel(scene, visibility);
  const plan = level && ctx.plans.get(level.id);
  const [roomChoice, setRoomChoice] = useState<string>();
  const roomId = plan?.rooms.some((r) => r.id === roomChoice) ? roomChoice : plan?.rooms[0]?.id;

  const found = useMemo(() => collisions(ctx, items), [ctx, items]);
  const selectedItem = items.find((i) => i.id === editor.selectedId);

  const furniture = useMemo(
    () => furnitureViews(ctx, items, scene, visibility, editor.selectedId, found),
    [ctx, items, found, scene, visibility, editor.selectedId],
  );
  const focusedLevel = views?.focusLevel(presented?.view);
  const focus = useMemo(
    () =>
      views && focusedLevel !== undefined
        ? views.apartmentFocus(model, overrides, scene, focusedLevel)
        : undefined,
    [views, focusedLevel, model, overrides, scene],
  );
  const shownScene = focus?.scene ?? scene;
  const shownFurniture = useMemo(
    () => (focus ? furniture.filter(focus.shows) : furniture),
    [focus, furniture],
  );

  const typeNameOf = (item: EditorItem) =>
    furnitureTypes.get(item.typeId)?.name ?? `Unknown type "${item.typeId}"`;
  const nameOf = (item: EditorItem) => item.name || typeNameOf(item);

  const pieces = useMemo(() => scenePieces(scene), [scene]);
  const pieceDraws = useMemo(() => new Map(scenePieceDraws(scene).map((p) => [p.id, p])), [scene]);
  const [selectedPieceId, setSelectedPieceId] = useState<string>();
  const [selectedRoomId, setSelectedRoomId] = useState<string>();
  const selectedPiece = selectedPieceId === undefined ? undefined : pieces.get(selectedPieceId);
  if (!editing && surface === 'add') setSurface(undefined);
  if (!editing && phoneFurniture === 'add') {
    setPhoneFurniture(undefined);
    setSnap('collapsed');
  }
  const [highlight, setHighlight] = useState<string>();
  useEffect(() => {
    if (highlight === undefined) return;
    return inScope((scope) => void scope.after(HIGHLIGHT_MS, () => setHighlight(undefined)));
  }, [highlight]);
  const [notice, setNotice] = useState<{ message: string }>();
  const dragRefusal = useRef<string | undefined>(undefined);
  const showNotice = useCallback((message: string) => setNotice({ message }), []);
  const selectedRoom = editing ? undefined : scene.roomFloors.find((r) => r.id === selectedRoomId);
  const selectRoomAt = (point: Vec3) => {
    const room = roomFloorAt(scene, visibility, point);
    setSelectedRoomId(room?.id);
    setSelectedPieceId(undefined);
    dispatch({ type: 'select' });
  };
  const selectPiece = (id: string | undefined) => {
    if (id !== undefined) setSelectedRoomId(undefined);
    setSelectedPieceId(id);
    if (id !== undefined) {
      setHighlight(id);
      dispatch({ type: 'select' });
    }
  };
  const [frame, setFrame] = useState<FrameRequest & { key: number }>();
  const [measuring, setMeasuring] = useState(false);
  const [measured, setMeasured] = useState<{ points: Measurement; missed: boolean }>({
    points: NO_MEASUREMENT,
    missed: false,
  });
  const [cross, setCross] = useState<[number, number]>([0.5, 0.5]);
  const pickAt = useRef<((x: number, y: number) => void) | undefined>(undefined);
  const measureApplies = !walking && !editing && !rendering;
  if (measuring && !measureApplies) {
    setMeasuring(false);
    setMeasured({ points: NO_MEASUREMENT, missed: false });
  }
  const startMeasure = () => {
    setLevelOpen(false);
    if (mobile) setPhoneTools(false);
    else {
      closePhotos();
      setSurface(undefined);
    }
    setSelectedPieceId(undefined);
    setSelectedRoomId(undefined);
    dispatch({ type: 'select' });
    setMeasured({ points: NO_MEASUREMENT, missed: false });
    setCross([0.5, 0.5]);
    setMeasuring(true);
  };
  const stopMeasure = () => {
    setMeasuring(false);
    setMeasured({ points: NO_MEASUREMENT, missed: false });
    document.querySelector<HTMLElement>(mobile ? '.stage-tools .hud-tools' : '.hud-tools')?.focus();
  };
  const measure = measuring
    ? {
        points: measured.points,
        pickRef: pickAt,
        onPick: (point: Vec3 | undefined) =>
          setMeasured((m) =>
            point ? { points: withPoint(m.points, point), missed: false } : { ...m, missed: true },
          ),
      }
    : undefined;

  const [focusId, setFocusId] = useState(() => (walkView ? undefined : initialFocus()));
  if (focusId !== undefined) {
    const piece = pieces.get(focusId);
    const item = piece ? undefined : editor.items.find((i) => i.id === focusId);
    if (piece || item || !placements.loading) {
      setFocusId(undefined);
      const key = (frame?.key ?? 0) + 1;
      const level = item && scene.levels.find((l) => l.id === item.levelId);
      if (piece) {
        setVisibility((v) => focusVisibility(scene, v, piece));
        selectPiece(piece.id);
        setSurface('furniture');
        setFrame({ ...frameFor(scene, piece), key });
      } else if (item && level) {
        const size = typeOf(ctx, item)?.size ?? UNKNOWN_SIZE;
        const apartmentId = ctx.plans
          .get(item.levelId)
          ?.rooms.find((r) => r.id === item.roomId)?.apartmentId;
        setVisibility((v) =>
          focusVisibility(scene, v, { levelId: level.id, ...(apartmentId && { apartmentId }) }),
        );
        setSelectedPieceId(undefined);
        dispatch({ type: 'select', id: item.id });
        setSurface('furniture');
        const center: Vec3 = [item.position.x, level.elevation + size.height / 2, item.position.z];
        const radius = Math.hypot(size.width, size.depth, size.height) / 2;
        setFrame({ ...frameFor(scene, { center, radius, exterior: false }), key });
      } else {
        showNotice('Not found in this home');
      }
    }
  }

  const openView = (next: NamedView, camera = true) => {
    if (!views) return;
    setView((now) => ({ view: next, on: true, before: now?.before ?? chosenVisibility }));
    setVisibility((v) => ({
      ...views.viewVisibility(scene, next),
      showRoomNames: v.showRoomNames,
    }));
    const at = views.viewFrame(scene, next);
    setFrame((f) => ({ ...(camera || !f ? at : { ...f, fov: at.fov }), key: (f?.key ?? 0) + 1 }));
  };
  const closeView = () => {
    if (view) {
      const { before } = view;
      setVisibility((v) => ({ ...before, showRoomNames: v.showRoomNames }));
    }
    setView(undefined);
    resetView.current?.();
  };
  const leaveView = () => setView((now) => (now?.on ? { ...now, on: false } : now));
  if (viewAsked && views && !walking) {
    setViewAsked(false);
    const asked = views.parseView(window.location.search, scene);
    if (asked) openView(asked, focusId !== undefined || initialFocus() === undefined);
  }
  const [waited, setWaited] = useState(false);
  if (waited !== (view !== undefined && !presented)) {
    setWaited(!waited);
    if (waited && view?.on) openView(view.view);
  }
  const named = view?.on ? view.view : undefined;
  useEffect(() => {
    if (!viewAsked) views?.writeViewUrl(named);
  }, [views, named, viewAsked]);

  const edit = (label: string, next: EditorItem[], selectedId?: string | null) =>
    editing &&
    dispatch({ type: 'edit', label, items: next, ...(selectedId !== undefined && { selectedId }) });

  const accepted = (outcome: Operation): EditorItem | undefined => {
    if (outcome.ok) return outcome.item;
    showNotice(outcome.reason);
    return undefined;
  };

  const commands = {
    place(typeId: string) {
      if (!editing || !level) return false;
      const item = accepted(
        createItem(ctx, items, {
          id: newId(),
          typeId,
          levelId: level.id,
          ...(roomId !== undefined && { roomId }),
        }),
      );
      if (!item) return false;
      edit('Place', [...items, item], item.id);
      return true;
    },
    rotate(steps: number) {
      if (!selectedItem) return;
      const rotated = accepted(rotateItem(ctx, items, selectedItem, steps));
      if (!rotated) return;
      edit(
        'Rotate',
        items.map((i) => (i.id === rotated.id ? rotated : i)),
      );
    },
    duplicate() {
      if (!selectedItem) return;
      const copy = accepted(duplicateItem(ctx, items, selectedItem, newId()));
      if (!copy) return;
      edit('Duplicate', [...items, copy], copy.id);
    },
    remove() {
      if (!selectedItem) return;
      edit(
        'Delete',
        items.filter((i) => i.id !== selectedItem.id),
        null,
      );
    },
    elevate(elevation: number) {
      if (!selectedItem) return;
      const raised = accepted(setElevation(ctx, items, selectedItem, elevation));
      if (!raised) return;
      edit(
        'Height',
        items.map((i) => (i.id === raised.id ? raised : i)),
      );
    },
    mount(mounting: PlacementMounting) {
      if (!selectedItem) return;
      const mounted = accepted(setMounting(ctx, items, selectedItem, mounting));
      if (!mounted) return;
      edit(
        'Mounting',
        items.map((i) => (i.id === mounted.id ? mounted : i)),
      );
    },
    colour(key: string, hex: string, live: boolean) {
      if (!editing || !selectedItem) return;
      const next = { ...selectedItem, params: { ...selectedItem.params, [key]: hex } };
      const dragging = editor.drag?.id === selectedItem.id;
      if (live || dragging) {
        if (!dragging) dispatch({ type: 'dragStart', id: selectedItem.id });
        dispatch({ type: 'dragMove', item: next });
        if (!live) dispatch({ type: 'dragEnd', label: 'Light colour' });
        return;
      }
      edit(
        'Light colour',
        items.map((i) => (i.id === next.id ? next : i)),
      );
    },
    relocate(id: string) {
      const item = items.find((i) => i.id === id);
      if (!item || !level) return;
      const moved = accepted(relocateItem(ctx, items, item, level.id, roomId));
      if (!moved) return;
      edit(
        'Move',
        items.map((i) => (i.id === id ? moved : i)),
        id,
      );
    },
  };

  const held = (outcome: Operation) => {
    dragRefusal.current = outcome.ok ? undefined : outcome.reason;
    if (outcome.ok) dispatch({ type: 'dragMove', item: outcome.item });
  };

  const handlers: FurnitureHandlers = {
    onSelect: (id) => {
      setSelectedPieceId(undefined);
      dispatch({ type: 'select', ...(id !== undefined && { id }) });
    },
    onMoveStart: (id) => {
      setSelectedPieceId(undefined);
      dispatch({ type: 'dragStart', id });
    },
    onRotateStart: (id) => dispatch({ type: 'dragStart', id }),
    onMove(id, target) {
      const current = items.find((i) => i.id === id);
      const before = editor.drag?.id === id ? editor.drag.before : undefined;
      if (!current || !before) return;
      held(moveItem(ctx, items, { ...current, rotationY: before.rotationY }, target));
    },
    onRotate(id, from, to) {
      const current = items.find((i) => i.id === id);
      const before = editor.drag?.id === id ? editor.drag.before : undefined;
      if (!current || !before) return;
      const r = rotationFromDrag(
        positionOf(current),
        from,
        to,
        before.rotationY,
        settings.rotationStep,
      );
      held(setRotation(ctx, items, current, r));
    },
    onPieceMove(id, target) {
      const current = items.find((i) => i.id === id);
      if (!current || editor.drag?.id !== id) return;
      held(movePiece(ctx, items, current, target));
    },
    onPieceTurn(id, from, to) {
      const current = items.find((i) => i.id === id);
      const before = editor.drag?.id === id ? editor.drag.before : undefined;
      const pose = before && loosePose(ctx, before);
      if (!current || !pose) return;
      const r = rotationFromDrag(pose.center, from, to, pose.rotationY, settings.rotationStep);
      held(turnPiece(ctx, items, current, r));
    },
    onDragEnd: () => {
      if (dragRefusal.current !== undefined) showNotice(dragRefusal.current);
      dragRefusal.current = undefined;
      dispatch({ type: 'dragEnd' });
    },
  };

  const showFurniture = () => {
    showPanel('furniture');
    setPhoneFurniture('inspector');
    if (snap === 'collapsed') setSnap('half');
  };
  const touchHandlers: FurnitureHandlers = {
    ...handlers,
    onLongPress(id) {
      dispatch({ type: 'dragCancel' });
      dispatch({ type: 'select', id });
      showFurniture();
    },
  };

  const selected: SelectedInfo | undefined = selectedItem && {
    name: nameOf(selectedItem),
    typeName: typeNameOf(selectedItem),
    href: piecePageHref(selectedItem.typeId, model.id, selectedItem.id),
    where: (() => {
      const p = ctx.plans.get(selectedItem.levelId);
      const room = p?.rooms.find((r) => r.id === selectedItem.roomId);
      return room ? `in ${room.name}` : p ? `on ${p.levelName}` : '';
    })(),
    mounting: mountingOfItem(selectedItem),
    mountings: (() => {
      const type = typeOf(ctx, selectedItem)?.type;
      return type ? mountingsFor(type) : [mountingOfItem(selectedItem)];
    })(),
    elevation: elevationOfItem(selectedItem),
    hangsAt: mountHeightOf(ctx, selectedItem),
    ...lightOf(typeOf(ctx, selectedItem)),
    problems: [
      ...(found.get(selectedItem.id)?.wallIds.length ? ['Overlaps a wall'] : []),
      ...(found.get(selectedItem.id)?.itemIds.length
        ? [
            `Overlaps ${found
              .get(selectedItem.id)!
              .itemIds.map((id) => {
                const other = items.find((i) => i.id === id);
                return other ? nameOf(other).toLowerCase() : id;
              })
              .join(', ')}`,
          ]
        : []),
    ],
  };

  const selectedOpening = scene.openings.find((o) => o.id === selectedPiece?.id);
  const pieceInfo: PieceInfo | undefined = selectedPiece && {
    name: selectedPiece.name,
    typeName: catalogTypeName(selectedPiece.typeId),
    href: piecePageHref(selectedPiece.typeId, model.id, selectedPiece.id),
    between: selectedOpening ? openingSides(scene, selectedOpening) : [],
  };
  const roomShown =
    selectedRoom !== undefined &&
    visibleScene(scene, visibility).roomFloors.some((r) => r.id === selectedRoom.id);
  const focusRoom = (room: RoomFloorDescriptor) => {
    const focused = focusOnRoom(scene, room);
    setVisibility(focused.show);
    setFrame({ ...focused.frame, key: (frame?.key ?? 0) + 1 });
  };
  const roomInfo: RoomInfo | undefined = selectedRoom && {
    name: selectedRoom.name,
    levelName: scene.levels.find((l) => l.id === selectedRoom.levelId)?.name ?? '',
    apartmentName: scene.apartments.find((a) => a.id === selectedRoom.apartmentId)?.name,
    onFocus: () => focusRoom(selectedRoom),
    lights: {
      on: !lightsOff.has(selectedRoom.roomId),
      onChange: (on) => switchLights(selectedRoom.roomId, on),
    },
  };

  const inspected =
    pieceInfo ??
    (roomShown && roomInfo
      ? { name: roomInfo.name, typeName: 'Room', href: undefined }
      : !editing && selected
        ? selected
        : undefined);
  const pieceDraw = selectedPieceId === undefined ? undefined : pieceDraws.get(selectedPieceId);
  const subjectShown = selectedPieceId
    ? !pieceDraw || groupShown(pieceDraw.group, scene, visibility)
    : selectedRoom
      ? roomShown
      : furniture.some((f) => f.id === editor.selectedId);
  const labelled = subjectShown ? (pieceInfo ?? roomInfo ?? selected) : undefined;
  if (surface === 'inspector' && !labelled) setSurface(undefined);
  if (phoneFurniture === 'inspector' && !labelled) {
    setPhoneFurniture(undefined);
    setSnap('collapsed');
  }

  const flagged: FlaggedItem[] = items.flatMap((item) => {
    const issues = issuesOf(ctx, item);
    const ignored = ignoredParams(item);
    if (!hasIssues(issues) && ignored.length === 0) return [];
    return [
      {
        id: item.id,
        label: nameOf(item),
        problems: [
          ...(issues.unknownType ? [`type "${item.typeId}" is not in the catalogue`] : []),
          ...(issues.missingLevel ? [`level "${item.levelId}" is not in the home model`] : []),
          ...(issues.missingRoom && !issues.missingLevel
            ? [`room "${item.roomId}" is not in the home model`]
            : []),
          ...(issues.offWall ? ['hangs on no wall (its wall is gone or moved)'] : []),
          ...(issues.aboveCeiling ? ['reaches above the ceiling'] : []),
          ...(ignored.length > 0 ? [`ignored: ${ignored.join(', ')}`] : []),
        ],
        canRelocate: editing && issues.missingLevel,
      },
    ];
  });

  const idle: FurnitureHandlers = {
    onSelect: () => {},
    onMoveStart: () => {},
    onRotateStart: () => {},
    onMove: () => {},
    onRotate: () => {},
    onDragEnd: () => {},
  };
  const inspect: FurnitureHandlers = {
    ...idle,
    onSelect: (id) => {
      setSelectedRoomId(undefined);
      handlers.onSelect(id);
    },
  };

  const controls = {
    homes,
    homeId: model.id,
    onSelectHome,
    scene,
    visibility: chosenVisibility,
    onChange: (v: Visibility) => {
      setVisibility(v);
      leaveView();
    },
    onWalk: () => {
      setLevelOpen(false);
      setRendering(false);
      setWalkView('first');
    },
    photoCount: photos.photos.length,
    openRequests: openRequests(photos.requests).length,
  };
  const shown: Surface | 'photos' | undefined = photosOpen ? 'photos' : surface;
  const clockOpen = mobile ? phoneClock : shown === 'clock';
  const dismissClock = () => {
    setScrubbingClock(false);
    if (mobile) setPhoneClock(false);
    else setSurface(undefined);
  };
  const toggleClock = () => {
    if (clockOpen) return closeSurface();
    if (!mobile) return toggleSurface('clock');
    setLevelOpen(false);
    setPhoneMap(false);
    setPhoneTools(false);
    setPhoneClock(true);
  };
  const toggleLevel = () => {
    if (!levelOpen) {
      setPhoneTools(false);
      setPhoneMap(false);
      if (!mobile && (surface === 'views' || surface === 'tools' || surface === 'map'))
        setSurface(undefined);
    }
    setLevelOpen(!levelOpen);
  };
  const toggleSurface = (next: Surface) => {
    setLevelOpen(false);
    closePhotos();
    setSurface(shown === next ? undefined : next);
  };
  const addOpen =
    editing &&
    (mobile
      ? panel === 'furniture' && phoneFurniture === 'add' && snap !== 'collapsed'
      : shown === 'add');
  const closeAdd = () => {
    if (mobile) {
      setPhoneFurniture(undefined);
      setSnap('collapsed');
    } else {
      setSurface(undefined);
    }
    document.querySelector<HTMLElement>('.hud-add')?.focus();
  };
  const toggleAdd = () => {
    if (addOpen) return closeAdd();
    if (!mobile) return toggleSurface('add');
    setPhoneTools(false);
    setPhoneMap(false);
    showPanel('furniture');
    setPhoneFurniture('add');
    setSnap('half');
  };
  const openPhonePanel = (id: PanelId) => {
    setPhoneTools(false);
    setPhoneMap(false);
    showPanel(id);
    if (snap === 'collapsed') setSnap('half');
  };
  const openFurniture = () => {
    if (mobile) return openPhonePanel('furniture');
    closePhotos();
    setSurface('furniture');
  };
  const closeSurface = () => {
    if (clockOpen) setScrubbingClock(false);
    const trigger = clockOpen
      ? mobile && !walking
        ? '.stage-tools .hud-tools'
        : '.scene-clock-trigger'
      : mobile
        ? phoneMap
          ? '.map-entry'
          : '.stage-tools .hud-tools'
        : shown === 'views'
          ? '.hud-views'
          : shown === 'map'
            ? '.map-entry'
            : (shown === 'furniture' || shown === 'inspector') &&
                document.querySelector('.selection-label')
              ? '.selection-label'
              : '.hud-tools';
    if (mobile) {
      setPhoneTools(false);
      setPhoneMap(false);
      setPhoneClock(false);
    } else {
      closePhotos();
      setSurface(undefined);
    }
    document.querySelector<HTMLElement>(trigger)?.focus();
  };
  const compactInspector =
    !!labelled &&
    (mobile
      ? !addOpen && panel === 'furniture' && (!editing || phoneFurniture === 'inspector')
      : shown === 'inspector');
  const closeInspector = () => {
    if (!mobile) return closeSurface();
    setSnap('collapsed');
    setPhoneFurniture(undefined);
    document
      .querySelector<HTMLElement>(
        editing
          ? '.item-toolbar [label="More: open the furniture panel"]'
          : '.piece-toolbar .item-toolbar-name',
      )
      ?.focus();
  };
  const changeSheetSnap = (next: SheetSnap) => {
    if (next === 'collapsed') {
      if (addOpen) return closeAdd();
      if (compactInspector) return closeInspector();
      document.querySelector<HTMLElement>('.stage-tools .hud-tools')?.focus();
    }
    setSnap(next);
  };
  const run = (id: ActionId): boolean => {
    const editingItem = editing && selectedItem !== undefined;
    switch (id) {
      case 'escape': {
        if (clockOpen) return (closeSurface(), true);
        const bigMap = document.querySelector<HTMLElement>(
          '.walk-map-large [label="Close the map"]',
        );
        if (bigMap) return (bigMap.click(), true);
        if (walking) {
          const options = document.querySelector<HTMLElement>(
            '.walk-options-toggle[expanded="true"]',
          );
          if (options) {
            options.click();
            options.focus();
            return true;
          }
        }
        if (levelOpen) {
          setLevelOpen(false);
          document.querySelector<HTMLElement>('.hud-level-trigger')?.focus();
          return true;
        }
        if (mobile && (phoneTools || phoneMap)) return (closeSurface(), true);
        if (addOpen) return (closeAdd(), true);
        if (!mobile && shown) return (closeSurface(), true);
        if (mobile && snap !== 'collapsed') return (changeSheetSnap('collapsed'), true);
        if (rendering) return false;
        if (measuring) return (stopMeasure(), true);
        if (
          editor.selectedId !== undefined ||
          selectedPieceId !== undefined ||
          selectedRoomId !== undefined
        ) {
          setSelectedPieceId(undefined);
          setSelectedRoomId(undefined);
          dispatch({ type: 'select' });
          return true;
        }
        if (walking) return (leaveWalk(), true);
        return false;
      }
      case 'help':
        setLevelOpen(false);
        setHelpAsked((n) => n + 1);
        if (mobile) setPhoneTools(true);
        else {
          closePhotos();
          setSurface('tools');
        }
        return true;
      case 'views':
        if (mobile) {
          showPanel('view');
          if (snap === 'collapsed') setSnap('half');
        } else toggleSurface('views');
        return true;
      case 'map': {
        if (walking) {
          const map = document.querySelector<HTMLElement>(
            '.walk-map-large [label="Close the map"], .walk-map',
          );
          return map ? (map.click(), true) : false;
        }
        if (mobile) {
          setLevelOpen(false);
          setPhoneMap((open) => !open);
        } else toggleSurface('map');
        return true;
      }
      case 'north': {
        const compass = document.querySelector<HTMLElement>('.compass');
        return compass ? (compass.click(), true) : false;
      }
      case 'measure':
        if (!measureApplies) return false;
        if (measuring) stopMeasure();
        else startMeasure();
        return true;
      case 'walk':
        controls.onWalk();
        return true;
      case 'rotate':
        return editingItem && (commands.rotate(1), true);
      case 'rotate-back':
        return editingItem && (commands.rotate(-1), true);
      case 'duplicate':
        return editingItem && (commands.duplicate(), true);
      case 'delete':
        return editingItem && (commands.remove(), true);
      case 'undo':
        return editing && canUndo(editor) && (dispatch({ type: 'undo' }), true);
      case 'redo':
        return editing && canRedo(editor) && (dispatch({ type: 'redo' }), true);
      default:
        return false;
    }
  };
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (connectOpen || keptByTarget(e)) return;
    const chord = chordOf(e);
    const action = chord && boundAction(chord, walking ? 'walk' : editing ? 'edit' : 'orbit');
    if (action && run(action.id)) e.preventDefault();
  });
  useEffect(() => inScope((scope) => void scope.listen(window, 'keydown', (e) => onKey(e))), []);
  const overviewOpen = mobile ? phoneMap : shown === 'map';
  const closeOverview = () => {
    if (mobile) setPhoneMap(false);
    else setSurface(undefined);
    document.querySelector<HTMLElement>('.map-entry')?.focus();
  };
  const overviewMap = overviewOpen && level && mapLevels.has(level.id) && (
    <div className="orbit-map-slot">
      <Minimap
        overview={{ levelId: level.id, onClose: closeOverview }}
        levels={mapLevels}
        groundLevelId={ground}
        northBearing={northBearing}
        roomId={undefined}
        requests={[]}
        photos={mapPhotos}
      />
    </div>
  );
  const stageStatus = {
    loading: placements.loading,
    save: placements.syncState.status,
    edited: editor.revision > 0,
    photosError: photos.error,
  };
  const toolsTrigger = mobile ? '.stage-tools .hud-tools' : '.hud-tools';
  const openConnect = () => {
    setLevelOpen(false);
    if (mobile) setPhoneTools(false);
    else setSurface(undefined);
    setConnectOpen(true);
  };
  const closeConnect = () => {
    setConnectOpen(false);
    document.querySelector<HTMLElement>(toolsTrigger)?.focus();
  };
  const toolsMenu = (
    <ToolsMenu
      {...controls}
      status={stageStatus}
      touch={mobile}
      helpAsked={helpAsked}
      onMeasure={measureApplies ? startMeasure : undefined}
      generationLimit={generated.limit}
      onClearGenerationLimit={() => void generated.clearLimit()}
      onFurniture={openFurniture}
      onConnectAi={openConnect}
      onViewPanel={mobile ? () => openPhonePanel('view') : undefined}
      onRequests={mobile ? () => openPhonePanel('requests') : undefined}
      className={mobile ? 'tools-popover' : undefined}
      clock={
        mobile
          ? {
              text: clockText(sceneClock.time.minute),
              simulated: sceneClock.simulated,
              open: toggleClock,
            }
          : undefined
      }
      photosOpen={mobile ? panel === 'photos' && snap !== 'collapsed' : photosOpen}
      onPhotos={() => {
        if (mobile) {
          if (panel === 'photos' && snap !== 'collapsed') {
            setPhoneTools(false);
            return changeSheetSnap('collapsed');
          }
          return openPhonePanel('photos');
        }
        if (photosOpen) closePhotos();
        else {
          setSurface(undefined);
          setPhotosOpen(true);
        }
      }}
    />
  );
  const photosPanel = photosChunk && (
    <photosChunk.PhotosPanel
      photos={photos}
      generated={generated}
      levels={scene.levels}
      tab={photosTab}
      onTab={setPhotosTab}
      selectedId={photoId}
      onSelect={setPhotoId}
      filters={photoFilters}
      onFilters={setPhotoFilters}
      viewing={viewed !== undefined}
      onViewFromHere={setViewingPhoto}
      overlay={overlay}
      onOverlay={setOverlay}
      onDraftPose={setDraftPose}
      onClose={closePhotos}
      compact={mobile}
    />
  );
  const furniturePanel = (
    <FurniturePanel
      editing={editing}
      onCloseInspector={compactInspector ? closeInspector : undefined}
      onOpenFurniture={compactInspector && editing ? openFurniture : undefined}
      loading={placements.loading}
      error={placements.error}
      sync={placements.syncState}
      levelName={level?.name ?? ''}
      piece={pieceInfo}
      room={roomShown ? roomInfo : undefined}
      selected={selected}
      onRotate={commands.rotate}
      onDuplicate={commands.duplicate}
      onDelete={commands.remove}
      onElevation={commands.elevate}
      onMounting={commands.mount}
      onLightColour={commands.colour}
      settings={settings}
      onSettings={setSettings}
      flagged={flagged}
      onSelectItem={(id) => dispatch({ type: 'select', id })}
      onRelocate={commands.relocate}
    />
  );
  const addFurniture = addOpen && (
    <Suspense fallback={null}>
      <AddFurniturePanel
        loading={placements.loading}
        error={placements.error}
        levelName={level?.name ?? ''}
        rooms={plan?.rooms ?? []}
        roomId={roomId}
        onRoomChange={setRoomChoice}
        categories={furnitureTypes.categories}
        onPlace={(typeId) => {
          if (commands.place(typeId)) closeAdd();
        }}
        onClose={closeAdd}
      />
    </Suspense>
  );
  const backdrop = chosenBackdrop ?? (presented ? views?.VIEW_BACKDROP : undefined);
  const shownBackdrop = backdrop ?? rigFor({ kind: 'free' }).backdrop;
  const nightSky =
    shownBackdrop === 'sky' && solarDirection(sceneClock.time, northBearing)[1] < -0.07;
  const hudTone = shownBackdrop === 'studio-dark' || nightSky ? 'light' : 'dark';
  const viewsControl = views && (
    <views.ViewsControl
      scene={scene}
      view={view?.view}
      onView={(next) => {
        const now = view?.view;
        if (!next) closeView();
        else if (now?.kind === 'section' && next.kind === 'section' && now.look === next.look)
          setView((v) => v && { ...v, view: next });
        else openView(next);
      }}
      backdrop={shownBackdrop}
      onBackdrop={setBackdrop}
      levelId={view && view.view.kind !== 'cutaway' ? undefined : level?.id}
      saving={saving}
      onSave={() => {
        const save = saveRender.current ?? saveImage.current;
        if (!save || saving) return;
        setSaving(true);
        const made = save(presented?.view.kind ?? 'free');
        const saved = async () => {
          try {
            await made;
          } catch {
            showNotice('The image could not be saved');
          } finally {
            setSaving(false);
          }
        };
        void saved();
      }}
      onRender={mobile || viewed ? undefined : () => setRendering((on) => !on)}
      rendering={rendering}
    />
  );
  const panelTitle =
    addOpen || compactInspector
      ? undefined
      : { view: 'View', furniture: 'Furniture', photos: 'Photos', requests: 'Requests' }[panel];
  const toolbar: FurnitureToolbarProps | undefined =
    mobile && !walking && editing && selectedItem
      ? {
          name: nameOf(selectedItem),
          href: piecePageHref(selectedItem.typeId, model.id, selectedItem.id),
          onRotate: commands.rotate,
          ...((mountingOfItem(selectedItem) === 'wall' || elevationOfItem(selectedItem) > 0) && {
            onRaise: (cm: number) => commands.elevate(elevationOfItem(selectedItem) + cm / 100),
          }),
          onDuplicate: commands.duplicate,
          onDelete: commands.remove,
          onMore: showFurniture,
        }
      : undefined;
  const side = layout === 'landscape';
  const sheetShown = mobile && !walking;
  const sheetVars = sheetShown && {
    '--sheet-size': sheetSize(snap, side, compactInspector),
    '--stage-inset': sheetSize(snap === 'full' ? 'half' : snap, side, compactInspector),
  };

  return (
    <div
      className={[
        'viewer',
        mobile && `mobile ${layout}`,
        walking && 'walking',
        editing && 'editing',
      ]
        .filter(Boolean)
        .join(' ')}
      data-hud-tone={hudTone}
      style={sheetVars ? (sheetVars as CSSProperties) : undefined}
    >
      {sheetShown && (
        <TopBar
          scene={scene}
          visibility={chosenVisibility}
          onChange={controls.onChange}
          onWalk={controls.onWalk}
          levelOpen={levelOpen}
          onLevelToggle={toggleLevel}
          onLevelDismiss={() => setLevelOpen(false)}
          tone={hudTone}
        />
      )}
      <div className="viewer-main">
        <div className="stage">
          <Scene
            scene={shownScene}
            visibility={visibility}
            target={orbitTarget(scene, visibility)}
            furniture={shownFurniture}
            handlers={
              walking || measuring ? idle : !editing ? inspect : mobile ? touchHandlers : handlers
            }
            editable={editing}
            touch={mobile}
            toolbar={toolbar}
            resetViewRef={resetView}
            northBearing={northBearing}
            markers={markers}
            lettersHidden={!showCompassLetters || named !== undefined}
            labels={named ? NONE : labels}
            rigView={presented && views?.viewRig(presented.view)}
            backdrop={backdrop}
            sceneTime={sceneClock.time}
            stage={
              views && (
                <>
                  <views.ImageExport actionRef={saveImage} cameraRef={viewCamera} />
                  {presented && (
                    <views.Stage
                      scene={scene}
                      view={presented.view}
                      backdrop={shownBackdrop}
                      visibility={visibility}
                      furniture={furniture}
                    />
                  )}
                </>
              )
            }
            onOrbit={leaveView}
            busy={(viewAsked && !walking) || (clockOpen && scrubbingClock)}
            walk={walkView && { figure: walk.figureRef, view: walkView }}
            photoMarkers={photoMarkers}
            onSelectPhoto={(id) => {
              setPhotoId(id);
              setPhotosTab('photos');
              setPhotosOpen(true);
              if (snap === 'collapsed') setSnap('half');
              if (walking) leaveWalk();
            }}
            requestGhosts={requestGhosts}
            viewpoint={viewpoint}
            paused={walking && cameraOpen}
            pieces={
              walking || measuring
                ? undefined
                : {
                    onSelectPiece: selectPiece,
                    highlightId: highlight,
                    ...(!editing && { onSelectRoom: selectRoomAt }),
                  }
            }
            roomOutline={roomShown ? selectedRoom : undefined}
            frame={frame}
            quality={quality}
            onNotice={showNotice}
            planColours={planColours}
            lightsOff={lightsOff}
            measure={measure}
          />
          {measuring && (
            <MeasureBar
              points={measured.points}
              missed={measured.missed}
              cross={cross}
              onCross={setCross}
              onPickCross={() => pickAt.current?.(...cross)}
              onClear={() => setMeasured({ points: NO_MEASUREMENT, missed: false })}
              onDone={stopMeasure}
            />
          )}
          <SkNotice className="viewer-toast" notice={notice} duration={4} />
          {connectOpen && (
            <Suspense fallback={null}>
              <ConnectAiPanel onClose={closeConnect} />
            </Suspense>
          )}
          {views && (
            <views.RenderMode
              scene={shownScene}
              furnitureFor={(v) => {
                const all = furnitureViews(ctx, items, scene, v);
                return focus ? all.filter(focus.shows) : all;
              }}
              loading={placements.loading}
              planColours={planColours}
              phone={mobile}
              on={rendering && !walking && !viewed}
              visibility={visibility}
              furniture={shownFurniture}
              view={presented?.view}
              backdrop={shownBackdrop}
              sceneTime={sceneClock.time}
              sceneSimulated={sceneClock.simulated}
              northBearing={northBearing}
              lightsOff={lightsOff}
              camera={viewCamera}
              saveRef={saveRender}
              onClose={() => setRendering(false)}
              onNotice={showNotice}
            />
          )}
          {mobile && !walking && inspected && (
            <PieceToolbar
              name={inspected.name}
              typeName={inspected.typeName}
              href={inspected.href}
              onDetails={showFurniture}
              onClose={() => {
                setSelectedRoomId(undefined);
                if (selectedItem) dispatch({ type: 'select' });
                else setSelectedPieceId(undefined);
              }}
            />
          )}
          {!walking && <EditBadge />}
          {editing && !walking && !rendering && (
            <EditActions
              open={addOpen}
              canUndo={canUndo(editor)}
              canRedo={canRedo(editor)}
              onAdd={toggleAdd}
              onUndo={() => dispatch({ type: 'undo' })}
              onRedo={() => dispatch({ type: 'redo' })}
              tone={hudTone}
            />
          )}
          {!walking && (
            <SkIconButton
              className="map-entry"
              size="compact"
              appearance="clear"
              tone={hudTone}
              icon="map"
              label="Floor overview"
              title={`Floor overview${hint('map')}`}
              pressed={overviewOpen}
              onClick={() =>
                mobile ? (phoneMap ? closeOverview() : setPhoneMap(true)) : toggleSurface('map')
              }
            />
          )}
          <SceneClock
            minute={sceneClock.time.minute}
            simulated={sceneClock.simulated}
            open={clockOpen}
            showChip={!mobile || walking || clockOpen}
            focusOnOpen={mobile && !walking}
            onToggle={toggleClock}
            onDismiss={dismissClock}
            onMinute={sceneClock.setMinute}
            onReset={sceneClock.reset}
            onScrub={setScrubbingClock}
          />
          {!walking && overviewMap}
          {viewed && overlay.on && (
            <img
              className="photo-overlay"
              src={photosApi.imageUrl(viewed.id)}
              alt=""
              style={{ opacity: overlay.opacity }}
            />
          )}
          {sheetShown && (
            <>
              <StageTools
                status={stageStatus}
                onResetView={viewed ? undefined : closeView}
                viewsOpen={panel === 'view' && snap !== 'collapsed'}
                onViews={() =>
                  panel === 'view' && snap !== 'collapsed'
                    ? changeSheetSnap('collapsed')
                    : openPhonePanel('view')
                }
                toolsOpen={phoneTools}
                onTools={() => setPhoneTools((open) => !open)}
                tools={toolsMenu}
                tone={hudTone}
              />
              <Hints />
            </>
          )}
          {walkView && (
            <WalkHud
              homeId={model.id}
              walk={walk}
              describe={describeFigure}
              view={walkView}
              onView={setWalkView}
              onExit={leaveWalk}
              northBearing={northBearing}
              declination={declination}
              onDeclination={saveDeclination}
              calibrationTargets={targetsFor}
              api={photosApi}
              requests={photos.requests}
              roomIdOf={roomIdOf}
              onGoTo={(request) => {
                const spot = requestSpot(request);
                const { yaw, pitch } = walk.figureRef.current;
                if (spot)
                  walk.place({ ...spot, yaw: request.yaw ?? yaw, pitch: request.pitch ?? pitch });
              }}
              onChoose={setChosenRequest}
              onSaved={() => void photos.reload()}
              onCamera={setCameraOpen}
              sensors={mobile}
              tone={hudTone}
              map={{
                levels: mapLevels,
                groundLevelId: ground,
                photos: mapPhotos,
                onPlace: placeFromMap,
              }}
              restored={
                restored && {
                  mode: restored.mode,
                  draft: restored.draft,
                  lostPhoto: restored.pending !== undefined,
                }
              }
            />
          )}
        </div>
        {!walking &&
          (mobile ? (
            <Sheet
              title={panelTitle}
              snap={snap}
              onSnap={changeSheetSnap}
              side={side}
              compact={compactInspector}
            >
              {panel === 'view' ? (
                <ViewPanel
                  scene={scene}
                  visibility={chosenVisibility}
                  onChange={controls.onChange}
                  onRoomNames={setRoomNames}
                  compassLetters={showCompassLetters}
                  onCompassLetters={setShowCompassLetters}
                  views={viewsControl}
                  quality={quality}
                  onQuality={setQuality}
                  planColours={planColours}
                  onPlanColours={setPlanColours}
                />
              ) : panel === 'furniture' ? (
                addOpen ? (
                  addFurniture
                ) : (
                  furniturePanel
                )
              ) : (
                photosPanel
              )}
            </Sheet>
          ) : (
            <>
              {labelled && (
                <SelectionLabel
                  name={labelled.name}
                  open={shown === 'inspector'}
                  onToggle={() => toggleSurface('inspector')}
                  tone={hudTone}
                />
              )}
              <HudCorners
                scene={scene}
                visibility={chosenVisibility}
                onChange={controls.onChange}
                onWalk={controls.onWalk}
                surface={shown}
                onSurface={toggleSurface}
                status={stageStatus}
                levelOpen={levelOpen}
                onLevelToggle={toggleLevel}
                onLevelDismiss={() => setLevelOpen(false)}
                onResetView={viewed ? undefined : closeView}
                tone={hudTone}
              />
              {shown && shown !== 'map' && shown !== 'clock' && (
                <div
                  className={`hud-surface hud-surface--${compactInspector ? 'inspector' : shown}`}
                >
                  {shown === 'photos' ? (
                    photosPanel
                  ) : shown === 'views' ? (
                    <ViewPanel
                      scene={scene}
                      visibility={chosenVisibility}
                      onChange={controls.onChange}
                      onRoomNames={setRoomNames}
                      compassLetters={showCompassLetters}
                      onCompassLetters={setShowCompassLetters}
                      views={viewsControl}
                      quality={quality}
                      onQuality={setQuality}
                      planColours={planColours}
                      onPlanColours={setPlanColours}
                      phone={false}
                    />
                  ) : shown === 'tools' ? (
                    toolsMenu
                  ) : shown === 'add' ? (
                    addFurniture
                  ) : (
                    furniturePanel
                  )}
                </div>
              )}
            </>
          ))}
      </div>
    </div>
  );
}
