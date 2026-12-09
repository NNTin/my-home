import type { HomeModel, SeedPlacement } from '@my-home/shared';
import { createScope } from '../../scope/scope';
import { DEFAULT_DELEGATE } from '../hands-report';
import type { CubeReport } from '../locate-report';
import { viewRay } from '../hands/geometry';
import { createHands, type Hands } from '../hands/landmarker';
import type { Mesh } from '../hands/mesh';
import { pinchPoint, pinchTracker } from '../hands/pinch';
import { cameraReader, readbackSize } from '../hands/readback';
import { CUBE_SIZE } from '../hands/room';
import { drawSkeleton } from '../hands/skeleton';
import { median, p95, type ImagePoint } from '../hands/stats';
import { carryFrame, CubeCarry, type CubeLine, type Look, type XrRay } from './cube-carry';
import { blockersOf } from './cube-motion';
import { toXr, type PlanTransform } from './frame';
import { cubeMesh, homeSolids, homeToXr, sceneMesh } from './home-scene';
import type { PlanPoint } from './match';
import { sceneRenderer } from './scene-renderer';
import { button } from './xr-overlay';

const VIEWS = ['see-through', 'opaque', 'lines'] as const;
const OPACITY = { 'see-through': 0.45, opaque: 1, lines: 0 };
const HAND_AT_M = 0.45;
const RAY = [1, 0.9, 0.45] as const;
const NOTHING: Mesh = { triangles: [], lines: [] };

export interface CubeSceneOptions {
  session: XRSession;
  gl: WebGL2RenderingContext;
  home: HomeModel;
  placements: readonly (SeedPlacement & { removedAt?: string | null })[];
  levelId: string | undefined;
  start: PlanPoint;
  overlay: HTMLElement;
  row: HTMLElement;
  record: (line: CubeLine) => void;
  hold: (on: boolean, now: number) => void;
}

interface Seen {
  hand: ImagePoint[] | null;
  ray: XrRay | null;
}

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

function handReader(session: XRSession, gl: WebGL2RenderingContext) {
  const binding = new XRWebGLBinding(session, gl);
  let reader: ((image: WebGLTexture) => ImageData) | null = null;
  return (camera: XRCamera): ImageData | null => {
    if (!reader) {
      const { width, height } = readbackSize(camera.width, camera.height);
      reader = cameraReader(gl, width, height);
    }
    const image = binding.getCameraImage(camera);
    return image ? reader(image) : null;
  };
}

export function startCubeScene(options: CubeSceneOptions) {
  const { session, gl, overlay, row } = options;
  const solids = options.levelId
    ? homeSolids(options.home, options.placements, options.levelId)
    : { floors: [], walls: [], items: [], barriers: [] };
  const paintScene = sceneRenderer(gl, sceneMesh(solids));
  const carry = new CubeCarry(blockersOf(solids), options.start, options.record);
  const tracker = pinchTracker();
  const camera = (session.enabledFeatures ?? []).includes('camera-access');
  const read = camera ? handReader(session, gl) : null;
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
  const life = createScope();
  let view: (typeof VIEWS)[number] = 'see-through';
  let frames = 0;
  let handFrames = 0;
  let seen: Seen = { hand: null, ray: null };

  const viewButton = button(row, 'Home: see-through', () => {
    view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length] ?? 'see-through';
    viewButton.textContent = `Home: ${view}`;
  });
  button(row, 'Cube to start', () => carry.reset());

  const load = async () => {
    try {
      const created = await createHands(DEFAULT_DELEGATE);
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
  if (camera) void load();

  const blind = (): Look => {
    seen = { hand: null, ray: null };
    return 'blind';
  };
  const analyse = (xrView: XRView, time: number): Look => {
    const image = xrView.camera;
    if (!hands || !read || !image) return blind();
    if (frames % 2 !== 0) return 'skipped';
    try {
      const from = performance.now();
      const pixels = read(image);
      if (!pixels) return blind();
      const middle = performance.now();
      const hand = hands.detect(pixels, time);
      readback.push(middle - from);
      inference.push(performance.now() - middle);
      if (hand) handFrames++;
      seen = { hand, ray: rayThrough(hand, xrView) };
      return 'seen';
    } catch (error) {
      handsState = `analysing a frame: ${message(error)}`;
      hands.close();
      hands = null;
      carry.release();
      return blind();
    }
  };

  return {
    get text(): string {
      if (carry.held) return 'Carrying the cube · open your hand to put it down';
      return handsState === 'on'
        ? 'Pinch the cube to carry it'
        : `Hands: ${handsState === 'loading' ? 'loading the hand model…' : handsState}`;
    },
    frame(xrView: XRView, time: number, now: number, plan: PlanTransform | null, floorY: number) {
      frames++;
      const look = analyse(xrView, time);
      const { width, height } = xrView.camera ?? { width: 1, height: 1 };
      const pixels = seen.hand?.map(({ x, y }) => ({ x: x * width, y: y * height })) ?? null;
      carryFrame(carry, tracker, look, { pixels, ray: seen.ray }, { plan, floorY, now });
      options.hold(carry.held, now);
      if (context) drawSkeleton(context, seen.hand, tracker.closed);
    },
    paint(
      framebuffer: WebGLFramebuffer | null,
      viewport: { x: number; y: number; width: number; height: number },
      viewProjection: Float32Array,
      plan: PlanTransform | null,
      floorY: number,
      lines: readonly number[],
    ) {
      const { ray } = seen;
      const cube = carry.cube;
      const tip = plan && ray && carry.held ? toXr({ ...plan, ty: 0 }, cube.x, 0, cube.z) : null;
      const overlayLines =
        tip && ray
          ? [
              ray.origin.x + ray.direction.x * HAND_AT_M,
              ray.origin.y + ray.direction.y * HAND_AT_M,
              ray.origin.z + ray.direction.z * HAND_AT_M,
              ...RAY,
              tip.x,
              floorY + CUBE_SIZE / 2,
              tip.z,
              ...RAY,
            ]
          : [];
      paintScene({
        framebuffer,
        viewport,
        viewProjection,
        home: plan && {
          placed: homeToXr(plan, floorY),
          opacity: OPACITY[view],
          solid: view !== 'lines',
          carried: options.levelId ? cubeMesh(cube, CUBE_SIZE, carry.held) : NOTHING,
        },
        lines: view === 'lines' || !plan ? lines : [],
        overlay: overlayLines,
      });
    },
    finish(): CubeReport {
      life.end();
      hands?.close();
      canvas.remove();
      return {
        hands: handsState,
        analysed: readback.length,
        handFrames,
        readback: { median: median(readback), p95: p95(readback) },
        inference: { median: median(inference), p95: p95(inference) },
        ...carry.stats,
      };
    },
  };
}
