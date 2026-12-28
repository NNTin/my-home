import type { HomeModel, ParamValues, Placement } from '@my-home/shared';
import { Matrix4 } from 'three';
import { createScope } from '../../scope/scope';
import { storedHands } from '../hands-report';
import type { CubeReport } from '../locate-report';
import { viewRay } from '../hands/geometry';
import { createHands, type Hands } from '../hands/landmarker';
import { pinchPoint, pinchTracker } from '../hands/pinch';
import { cameraImageReader } from '../hands/readback';
import { CUBE_SIZE } from '../hands/room';
import { drawSkeleton } from '../hands/skeleton';
import { median, p95, type ImagePoint } from '../hands/stats';
import { placed, xrToHome } from './ar-camera';
import { arHome } from './ar-home';
import { startArView } from './ar-view';
import { carryFrame, CubeCarry, type CubeLine, type Look, type XrRay } from './cube-carry';
import { blockersOf } from './cube-motion';
import type { PlanTransform } from './frame';
import { handJoints, type Point3 } from './hand-joints';
import { handsTurn } from './frame-turns';
import { cubeMesh, homeSolids, homeToXr, sceneMesh } from './home-scene';
import { objectsWanted } from './objects/setting';
import type { ObjectsLine } from './objects/types';
import { sceneRenderer } from './scene-renderer';
import { button } from './xr-overlay';
import type { ShownLine, ShownWhy } from '@my-home/shared/locate';
import { shownViews } from './shown-view';

const NOTHING = { triangles: [], lines: [] };
const NO_DOORS: ReadonlyMap<string, number> = new Map();
const WARM_FRAMES = 3;

export const AR_LAYER: XRWebGLLayerInit = {
  alpha: true,
  antialias: false,
  framebufferScaleFactor: 0.5,
};

export interface CubeSceneOptions {
  session: XRSession;
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  references: {
    home: HomeModel;
    placements: readonly Placement[];
    overrides: ReadonlyMap<string, ParamValues>;
  };
  start: { x: number; y: number; z: number; levelId?: string | undefined };
  overlay: HTMLElement;
  row: HTMLElement;
  record: (line: CubeLine | ObjectsLine | Omit<ShownLine, 't'>) => void;
  quiet?: boolean;
}

interface Seen {
  hand: ImagePoint[] | null;
  ray: XrRay | null;
  joints: Point3[] | null;
}

type ArView = ReturnType<typeof startArView>;
type Objects = ReturnType<typeof import('./objects/xr-objects').startObjects>;
type Doors = ReturnType<typeof import('./doors/xr-doors').startDoors>;

const UNSEEN: Seen = { hand: null, ray: null, joints: null };
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function rayThrough(hand: readonly ImagePoint[] | null, view: XRView): XrRay | null {
  const middle = hand ? pinchPoint(hand) : null;
  if (!middle) return null;
  const { origin, direction } = viewRay(
    middle.x,
    middle.y,
    view.projectionMatrix,
    view.transform.matrix,
  );
  return {
    origin: { x: origin.x, y: origin.y, z: origin.z },
    direction: { x: direction.x, y: direction.y, z: direction.z },
  };
}

export function startCubeScene(options: CubeSceneOptions) {
  const { session, gl, overlay, row, start, quiet = false } = options;
  const { home, placements, overrides } = options.references;
  const solids = start.levelId
    ? homeSolids(home, placements, start.levelId)
    : { floors: [], walls: [], items: [], barriers: [] };
  const paintShapes = sceneRenderer(gl, sceneMesh(solids));
  const carry = new CubeCarry(blockersOf(solids), start, options.record);
  const tracker = pinchTracker();
  const camera = !quiet && (session.enabledFeatures ?? []).includes('camera-access');
  const read = camera ? cameraImageReader(session, gl) : null;
  const canvas = document.createElement('canvas');
  canvas.className = 'android-hands-skeleton';
  canvas.width = Math.round(innerWidth * devicePixelRatio);
  canvas.height = Math.round(innerHeight * devicePixelRatio);
  overlay.append(canvas);
  const context = canvas.getContext('2d');
  const readback: number[] = [];
  const inference: number[] = [];
  let hands: Hands | null = null;
  let handsState = camera ? 'loading' : 'no camera access';
  let viewState = start.levelId ? 'loading the home' : 'off (the start is outdoors)';
  let ar: ArView | null = null;
  const life = createScope();
  let frames = 0;
  let handFrames = 0;
  let seen: Seen = UNSEEN;
  let warmed = 0;
  let objects: Objects | null = null;
  let xrFrame: XRFrame | null = null;
  let objectsFailure: string | null = null;
  let doors: Doors | null = null;
  let doorsFailure: string | null = null;
  let walked = false;
  const showing = shownViews(options.record);
  const shown = { walk: 0, simple: 0, size: '' };

  if (!quiet) button(row, 'Cube to start', () => carry.reset());

  const loadHands = async () => {
    try {
      const created = await createHands(storedHands().delegate);
      if (life.ended) {
        created.close();
        return;
      }
      hands = created;
      handsState = 'on';
    } catch (error) {
      handsState = `the hand model: ${message(error)}`;
    }
  };
  const openView = (): ArView | null => {
    try {
      return startArView(gl, options.canvas, arHome(home, placements, overrides, true));
    } catch (error) {
      viewState = `simple shapes (${message(error)})`;
      return null;
    }
  };
  const loadObjects = async () => {
    try {
      const { startObjects } = await import('./objects/xr-objects');
      if (!life.ended)
        objects = startObjects({
          session,
          gl,
          home,
          surfaces: solids.items.map(({ polygon, top, seat }) => ({ polygon, top: seat ?? top })),
          row,
          record: options.record,
        });
    } catch (error) {
      objectsFailure = `not loaded (${message(error)})`;
    }
  };
  if (camera) void loadHands();
  const loadDoors = async (levelId: string) => {
    try {
      const { startDoors } = await import('./doors/xr-doors');
      if (!life.ended) doors = startDoors({ home, overrides, levelId });
    } catch (error) {
      doorsFailure = `- doors in AR: not loaded (${message(error)})`;
    }
  };
  if (quiet || objectsWanted()) void loadObjects();
  if (start.levelId) void loadDoors(start.levelId);
  const opened = start.levelId ? openView() : null;
  ar = opened;

  const blind = (): Look => {
    seen = UNSEEN;
    return 'blind';
  };
  const analyse = (xrView: XRView, time: number): Look => {
    const image = xrView.camera;
    if (!hands || !read || !image) return blind();
    if (!handsTurn(frames)) return 'skipped';
    try {
      const from = performance.now();
      const pixels = read(image);
      if (!pixels) return blind();
      const middle = performance.now();
      const hand = hands.detect(pixels, time);
      readback.push(middle - from);
      inference.push(performance.now() - middle);
      if (hand) handFrames++;
      const { projectionMatrix, transform } = xrView;
      seen = {
        hand,
        ray: rayThrough(hand, xrView),
        joints: hand && handJoints(hand, hands.world(), projectionMatrix, transform.matrix),
      };
      return 'seen';
    } catch (error) {
      handsState = `analysing a frame: ${message(error)}`;
      hands.close();
      hands = null;
      carry.release();
      return blind();
    }
  };

  const drop = (view: ArView, error: unknown) => {
    ar = null;
    viewState = `simple shapes (${message(error)})`;
    try {
      view.dispose();
    } catch (failed) {
      viewState = `simple shapes (${message(error)}; ${message(failed)})`;
    }
  };
  const aim = (view: ArView, xrView: XRView, plan: PlanTransform | null, floorY: number) => {
    const { matrix } = xrView.transform;
    const toHome = xrToHome(
      plan ?? { yaw: 0, tx: start.x - (matrix[12] ?? 0), tz: start.z - (matrix[14] ?? 0), ty: 0 },
      floorY,
      start.y,
    );
    Object.assign(view.frame, {
      view: { projection: xrView.projectionMatrix, matrix },
      toHome,
      hand: seen.joints?.map(({ x, y, z }) => placed(toHome, x, y, z)) ?? null,
      pinching: tracker.closed,
      cube: quiet ? null : { ...carry.cube, y: start.y, held: carry.held },
      doors: doors?.angles ?? NO_DOORS,
    });
  };
  const walk = (
    layer: XRWebGLLayer,
    xrView: XRView,
    plan: PlanTransform | null,
    floorY: number,
  ): ShownWhy => {
    const view = ar;
    if (!plan && (!view || warmed >= WARM_FRAMES)) return 'no pose';
    if (!view) return 'off';
    aim(view, xrView, plan, floorY);
    try {
      const drawn = view.render(performance.now() / 1000, {
        framebuffer: plan ? layer.framebuffer : null,
        width: layer.framebufferWidth,
        height: layer.framebufferHeight,
      });
      if (drawn === 'drawn' && !plan) warmed++;
      if (!plan) return 'no pose';
      if (drawn !== 'drawn') return drawn;
      viewState = 'on';
      shown.walk++;
      shown.size = `${layer.framebufferWidth} × ${layer.framebufferHeight}`;
      return 'drawn';
    } catch (error) {
      drop(view, error);
      return plan ? 'off' : 'no pose';
    }
  };

  const paintSimple = (
    layer: XRWebGLLayer,
    xrView: XRView,
    plan: PlanTransform | null,
    floorY: number,
    lines: readonly number[],
  ) => {
    const matrix = new Matrix4()
      .fromArray(Array.from(xrView.projectionMatrix))
      .multiply(new Matrix4().fromArray(Array.from(xrView.transform.inverse.matrix)));
    paintShapes({
      framebuffer: layer.framebuffer,
      viewport: layer.getViewport(xrView) ?? { x: 0, y: 0, width: 1, height: 1 },
      viewProjection: new Float32Array(matrix.elements),
      home: plan && {
        placed: homeToXr(plan, floorY),
        carried: start.levelId && !quiet ? cubeMesh(carry.cube, CUBE_SIZE, carry.held) : NOTHING,
      },
      lines: plan ? [] : lines,
    });
  };

  return {
    get text(): string {
      if (carry.held) return 'Carrying the cube · open your hand to put it down';
      const view = viewState === 'on' ? '' : ` · view: ${viewState}`;
      const note =
        handsState === 'on'
          ? 'Pinch the cube to carry it'
          : `Hands: ${handsState === 'loading' ? 'loading the hand model…' : handsState}`;
      const measuring = objectsFailure
        ? `Objects: ${objectsFailure} · `
        : objects
          ? `${objects.text} · `
          : '';
      const watching = doors?.text ? `${doors.text} · ` : '';
      return `${measuring}${watching}${note}${view}`;
    },
    begin(frame: XRFrame, tracked: boolean) {
      xrFrame = frame;
      if (!tracked) showing('camera', 'no tracking');
      opened?.settle();
    },
    draw(
      layer: XRWebGLLayer,
      xrView: XRView,
      time: number,
      plan: PlanTransform | null,
      floorY: number,
      lines: readonly number[],
      checked: boolean,
    ) {
      frames++;
      const look = analyse(xrView, time);
      const where = { frame: xrFrame, plan, floorY, checked };
      objects?.frame(xrView, time, frames, viewState !== 'loading the home', where);
      doors?.frame(xrView, frames, where);
      const { width, height } = xrView.camera ?? { width: 1, height: 1 };
      const pixels = seen.hand?.map(({ x, y }) => ({ x: x * width, y: y * height })) ?? null;
      const at = { plan, floorY, now: performance.now() };
      carryFrame(carry, tracker, look, { pixels, ray: seen.ray }, at);
      if (context) drawSkeleton(context, walked ? null : seen.hand, tracker.closed);
      const why = walk(layer, xrView, plan, floorY);
      walked = why === 'drawn';
      showing(walked ? 'home' : plan ? 'shapes' : 'camera', why);
      if (!walked) {
        if (plan) shown.simple++;
        paintSimple(layer, xrView, plan, floorY, lines);
      }
      opened?.settle();
    },
    finish(): CubeReport {
      life.end();
      hands?.close();
      ar?.dispose();
      canvas.remove();
      return {
        hands: handsState,
        view: viewState,
        shown,
        objects: objectsFailure ?? objects?.finish() ?? null,
        doors: doors?.finish() ?? (doorsFailure ? [doorsFailure] : null),
        analysed: readback.length,
        handFrames,
        readback: { median: median(readback), p95: p95(readback) },
        inference: { median: median(inference), p95: p95(inference) },
        ...carry.stats,
      };
    },
  };
}
