import { Matrix4 } from 'three';
import type { Scope } from '../../scope/scope';
import {
  CADENCES,
  DEFAULT_DELEGATE,
  DELEGATES,
  cadenceFor,
  type Cadence,
  type ComboMeasure,
  type Delegate,
  type DepthMeasure,
  type HandsResult,
  type Timing,
} from '../hands-report';
import { roomRenderer } from './draw';
import { onFloor, pick, pointAt, viewRay } from './geometry';
import { createHands, loadedSizes, type Hands } from './landmarker';
import { rayLines, roomMesh } from './mesh';
import { INDEX_TIP, WRIST, pinchPoint, pinchTracker } from './pinch';
import { cameraReader, readbackSize } from './readback';
import {
  CUBE_SIZE,
  DROP_WITHIN_M,
  destination,
  distanceTo,
  grabbables,
  resetCubes,
  roomAt,
  targetOf,
  type Room,
} from './room';
import { sessionEnding } from './ending';
import { scriptedRun, type ScriptedRun } from './script';
import { drawSkeleton } from './skeleton';
import { median, p95, type ImagePoint } from './stats';

export interface HandsOptions {
  overlay: HTMLElement;
  end: HTMLElement;
  depth: boolean;
  scope: Scope;
  channel: string;
  thermal: () => Promise<string | undefined>;
}

const MOST_MS = 8 * 60_000;
const THERMAL_EVERY_MS = 30_000;
const PLACE_AFTER_MS = 4000;
const HAND_AT_M = 0.45;

interface CameraView {
  camera?: { width: number; height: number };
}

interface CameraBinding {
  getCameraImage(camera: object): WebGLTexture | null;
  getDepthInformation?(view: XRView): { width: number; height: number } | null | undefined;
}

interface Bucket {
  times: number[];
  readback: number[];
  inference: number[];
  inferences: number;
  handFrames: number;
}

const bucket = (): Bucket => ({
  times: [],
  readback: [],
  inference: [],
  inferences: 0,
  handFrames: 0,
});
const timing = (values: readonly number[]): Timing => ({
  median: median(values),
  p95: p95(values),
});
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const key = (delegate: Delegate, cadence: Cadence) => `${delegate}/${cadence}`;

function button(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.addEventListener('click', onClick);
  parent.append(element);
  return element;
}

async function arSupported(): Promise<boolean> {
  try {
    return (await navigator.xr?.isSessionSupported('immersive-ar')) ?? false;
  } catch {
    return false;
  }
}

export default async function measureHands(options: HandsOptions): Promise<HandsResult> {
  const { overlay, end, depth, scope } = options;
  const requested = [
    'local-floor',
    'camera-access',
    'hit-test',
    'dom-overlay',
    ...(depth ? ['depth-sensing'] : []),
  ];
  const result: HandsResult = {
    step: depth ? 'depth' : 'hands',
    supported: false,
    requested,
    granted: [],
    channel: options.channel,
    files: { modelBytes: null, wasmBytes: null, loadMs: null },
    camera: null,
    readback: null,
    room: null,
    combos: [],
    handsOff: { frames: 0, frame: { median: null, p95: null } },
    runs: [],
    depth: null,
    thermal: [],
    seconds: 0,
    endedBy: 'never started',
    error: null,
  };
  if (!navigator.xr) return { ...result, error: 'this browser has no WebXR' };
  let session: XRSession;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor', 'camera-access'],
      optionalFeatures: ['hit-test', 'dom-overlay', ...(depth ? ['depth-sensing'] : [])],
      domOverlay: { root: overlay },
      ...(depth
        ? {
            depthSensing: {
              usagePreference: ['cpu-optimized', 'gpu-optimized'],
              dataFormatPreference: ['luminance-alpha', 'float32', 'unsigned-short'],
            },
          }
        : {}),
    });
  } catch (error) {
    return { ...result, supported: await arSupported(), error: message(error) };
  }
  result.supported = true;

  const panel = document.createElement('div');
  panel.className = 'android-hands';
  const prompt = document.createElement('p');
  panel.append(prompt);
  const row = document.createElement('div');
  row.className = 'android-hands-actions';
  panel.append(row);
  const canvas = document.createElement('canvas');
  canvas.className = 'android-hands-skeleton';
  canvas.width = Math.round(innerWidth * devicePixelRatio);
  canvas.height = Math.round(innerHeight * devicePixelRatio);
  overlay.append(canvas, panel);
  const context = canvas.getContext('2d');

  let delegate: Delegate = DEFAULT_DELEGATE;
  let cadence: Cadence = cadenceFor(delegate);
  let handsOn = true;
  let hands: Hands | null = null;
  const loaded = (): Hands | null => hands;
  let switching = true;
  let run: ScriptedRun | null = null;
  let room: Room | null = null;
  let held: number | null = null;
  let heldIntended = false;
  let offset = { x: 0, z: 0 };
  let lastHand: ImagePoint[] | null = null;
  let frameIndex = 0;
  let firstFrame: number | null = null;
  let lastTime: number | null = null;
  let lastState = '';
  let ended = false;
  const buckets = new Map<string, Bucket>();
  const off: number[] = [];
  const tracker = pinchTracker();
  const depthCost: number[] = [];
  const wrist: number[] = [];
  const indexTip: number[] = [];
  const depthMeasure: DepthMeasure | null = depth
    ? {
        usage: null,
        format: null,
        widthPx: null,
        heightPx: null,
        calls: 0,
        missing: 0,
        cost: { median: null, p95: null },
        wristSamples: 0,
        wristM: { median: null, p95: null },
        indexTipSamples: 0,
        indexTipM: { median: null, p95: null },
      }
    : null;

  const runActive = () => run !== null && run.phase !== 'done';
  const startRun = button(row, 'Start run', () => {
    if (runActive() || switching || !room) return;
    resetCubes(room);
    held = null;
    run = scriptedRun(delegate, cadence, performance.now());
    result.runs.push(run.measure);
  });
  const done = button(row, 'Done pinching', () => run?.donePinching());
  const handsButton = button(row, 'Hands: on', () => {
    handsOn = !handsOn;
    if (!handsOn) lastHand = null;
  });
  const delegateButton = button(row, `Delegate: ${DEFAULT_DELEGATE}`, () => {
    if (runActive() || switching) return;
    delegate = DELEGATES[(DELEGATES.indexOf(delegate) + 1) % DELEGATES.length]!;
    cadence = cadenceFor(delegate);
    void load();
  });
  const cadenceButton = button(row, 'Every second frame', () => {
    if (runActive()) return;
    cadence = CADENCES[(CADENCES.indexOf(cadence) + 1) % CADENCES.length]!;
  });
  panel.addEventListener('beforexrselect', (event) => event.preventDefault());

  const load = async () => {
    switching = true;
    hands?.close();
    hands = null;
    lastHand = null;
    const from = performance.now();
    try {
      const created = await createHands(delegate);
      if (ended) {
        created.close();
        return;
      }
      hands = created;
      if (result.files.loadMs === null) {
        result.files.loadMs = performance.now() - from;
        result.files = { ...result.files, ...loadedSizes() };
      }
    } catch (error) {
      result.error = `the hand model (${delegate}): ${message(error)}`;
    } finally {
      switching = false;
    }
  };

  const started = performance.now();
  const readThermal = async () => {
    let status: string | undefined;
    try {
      status = await options.thermal();
    } catch {
      status = undefined;
    }
    const seconds = Math.round((performance.now() - started) / 1000);
    result.thermal.push(`+${seconds} s ${status ?? 'unknown'}`);
  };

  const ending = sessionEnding(session, end, scope);
  let failedBy: string | null = null;
  const finished = new Promise<void>((resolve) => session.addEventListener('end', () => resolve()));
  const glCanvas = document.createElement('canvas');
  let hitSource: XRHitTestSource | undefined;
  try {
    const gl = glCanvas.getContext('webgl2', { xrCompatible: true });
    if (!gl) throw new Error('no WebGL2 context');
    await gl.makeXRCompatible();
    const layer = new XRWebGLLayer(session, gl, { alpha: false });
    await session.updateRenderState({ baseLayer: layer });
    const space = await session.requestReferenceSpace('local-floor');
    const viewer = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource?.({ space: viewer });
    const binding = new XRWebGLBinding(session, gl) as unknown as CameraBinding;
    const draw = roomRenderer(gl);
    let reader: ((image: WebGLTexture) => ImageData) | null = null;
    result.granted = [...(session.enabledFeatures ?? [])];
    if (depthMeasure && result.granted.includes('depth-sensing')) {
      try {
        depthMeasure.usage = session.depthUsage ?? null;
        depthMeasure.format = session.depthDataFormat ?? null;
      } catch (error) {
        result.error = `depth sensing: ${message(error)}`;
      }
    }
    const limit = scope.after(MOST_MS, () => void ending.stop(`the ${MOST_MS / 60_000} min limit`));
    const thermalTimer = scope.every(THERMAL_EVERY_MS, () => void readThermal());
    session.addEventListener('end', () => {
      ended = true;
      limit();
      thermalTimer();
    });
    void readThermal();
    void load();

    const place = (floorY: number, how: NonNullable<HandsResult['room']>, view: XRView) => {
      const m = view.transform.matrix;
      room = roomAt(
        floorY,
        { x: view.transform.position.x, z: view.transform.position.z },
        { x: -m[8]!, z: -m[10]! },
      );
      result.room = how;
    };

    const onFrame = (time: number, frame: XRFrame) => {
      session.requestAnimationFrame(onFrame);
      const pose = frame.getViewerPose(space);
      const view = pose?.views[0];
      if (!view) return;
      firstFrame ??= time;
      const now = performance.now();
      const current = !handsOn ? 'off' : hands ? key(delegate, cadence) : 'loading';
      if (current !== lastState) lastTime = null;
      lastState = current;
      const into =
        current === 'off' || current === 'loading'
          ? null
          : (buckets.get(current) ?? buckets.set(current, bucket()).get(current)!);
      if (lastTime !== null && current !== 'loading')
        (into ? into.times : off).push(time - lastTime);
      lastTime = time;
      frameIndex++;

      if (!room) {
        const hit = hitSource ? frame.getHitTestResults(hitSource)[0]?.getPose(space) : undefined;
        if (hit) place(hit.transform.position.y, 'hit test', view);
        else if (time - firstFrame > PLACE_AFTER_MS) place(0, 'the floor of local-floor', view);
      }

      const camera = (view as unknown as CameraView).camera;
      let analysed = false;
      if (camera && !result.camera) {
        result.camera = { widthPx: camera.width, heightPx: camera.height };
        const size = readbackSize(camera.width, camera.height);
        result.readback = { widthPx: size.width, heightPx: size.height };
        reader = cameraReader(gl, size.width, size.height);
      }
      if (into && hands && camera && reader && (cadence === 'every' || frameIndex % 2 === 0)) {
        const from = performance.now();
        const image = binding.getCameraImage(camera);
        if (image) {
          try {
            const pixels = reader(image);
            const read = performance.now();
            lastHand = hands.detect(pixels, time);
            into.readback.push(read - from);
            into.inference.push(performance.now() - read);
            into.inferences++;
            if (lastHand) into.handFrames++;
            analysed = true;
          } catch (error) {
            result.error ??= `analysing a frame (${delegate}): ${message(error)}`;
            lastHand = null;
          }
        }
      }

      const width = camera?.width ?? 1;
      const height = camera?.height ?? 1;
      const inPixels = lastHand?.map((point) => ({ x: point.x * width, y: point.y * height }));
      const middle = lastHand ? pinchPoint(lastHand) : null;
      const ray = middle
        ? viewRay(middle.x, middle.y, view.projectionMatrix, view.transform.matrix)
        : null;
      const target = run?.phase === 'move' ? targetOf(run.measure.tries) : null;
      if (analysed) {
        const change = tracker.update(inPixels ?? null, now);
        run?.frame(now, inPixels ?? null);
        run?.pinch(change);
        const grabbing = !run || run.phase === 'move' || run.phase === 'done';
        if (room && grabbing && change === 'closed') {
          held = ray ? pick(ray, grabbables(room)) : null;
          heldIntended = held !== null && held === target;
          const cube = held === null ? null : room.cubes[held]!;
          const floor = ray ? onFloor(ray, room.floorY) : null;
          offset = cube && floor ? { x: cube.x - floor.x, z: cube.z - floor.z } : { x: 0, z: 0 };
          if (held === null && run?.phase === 'move') run.drop(false, false);
        }
        if (room && change === 'opened' && held !== null) {
          const cube = room.cubes[held]!;
          const within = heldIntended && distanceTo(cube, destination(cube)) <= DROP_WITHIN_M;
          if (within) cube.at = cube.at === 'home' ? 'mark' : 'home';
          run?.drop(heldIntended, within);
          held = null;
        }
      } else if (!handsOn && room && held !== null) held = null;
      if (room && held !== null && tracker.closed && ray) {
        const floor = onFloor(ray, room.floorY);
        const cube = room.cubes[held]!;
        if (floor) {
          cube.x = floor.x + offset.x;
          cube.z = floor.z + offset.z;
        }
      }

      if (depthMeasure && lastHand && analysed) {
        const from = performance.now();
        if (depthMeasure.usage === 'cpu-optimized') {
          let info: XRCPUDepthInformation | null | undefined;
          try {
            info = frame.getDepthInformation(view);
          } catch {
            info = null;
          }
          depthCost.push(performance.now() - from);
          depthMeasure.calls++;
          if (!info) depthMeasure.missing++;
          else {
            depthMeasure.widthPx = info.width;
            depthMeasure.heightPx = info.height;
            for (const [index, samples] of [
              [WRIST, wrist],
              [INDEX_TIP, indexTip],
            ] as const) {
              const point = lastHand[index];
              if (!point || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) continue;
              try {
                const metres = info.getDepthInMeters(point.x, point.y);
                if (Number.isFinite(metres) && metres > 0) samples.push(metres);
              } catch {
                continue;
              }
            }
          }
        } else if (depthMeasure.usage === 'gpu-optimized' && binding.getDepthInformation) {
          let info: { width: number; height: number } | null | undefined;
          try {
            info = binding.getDepthInformation(view);
          } catch {
            info = null;
          }
          depthCost.push(performance.now() - from);
          depthMeasure.calls++;
          if (!info) depthMeasure.missing++;
          else {
            depthMeasure.widthPx = info.width;
            depthMeasure.heightPx = info.height;
          }
        }
      }

      const matrix = new Matrix4()
        .fromArray(Array.from(view.projectionMatrix))
        .multiply(new Matrix4().fromArray(Array.from(view.transform.inverse.matrix)));
      const cube = room && held !== null ? room.cubes[held]! : null;
      const lines =
        ray && cube && room
          ? rayLines(pointAt(ray, HAND_AT_M), {
              x: cube.x,
              y: room.floorY + CUBE_SIZE / 2,
              z: cube.z,
            })
          : [];
      draw(
        layer.framebuffer,
        layer.getViewport(view) ?? { x: 0, y: 0, width: 1, height: 1 },
        new Float32Array(matrix.elements),
        room ? roomMesh(room, target, held) : { triangles: [], lines: [] },
        lines,
      );
      if (context) drawSkeleton(context, handsOn ? lastHand : null, tracker.closed);

      const text = !room
        ? 'Point the phone at the floor'
        : switching
          ? `Loading the hand model (${delegate})…`
          : (run?.prompt(now) ??
            'Hold your hand in view, pinch to grab a cube. Start run when ready.');
      if (prompt.textContent !== text) prompt.textContent = text;
      startRun.disabled = runActive() || switching || !room;
      done.hidden = run?.phase !== 'pinch';
      handsButton.textContent = `Hands: ${handsOn ? 'on' : 'off'}`;
      delegateButton.textContent = `Delegate: ${delegate}`;
      delegateButton.disabled = runActive() || switching;
      cadenceButton.textContent = cadence === 'every' ? 'Every frame' : 'Every second frame';
      cadenceButton.disabled = runActive();
    };
    session.requestAnimationFrame(onFrame);
    await finished;
  } catch (error) {
    result.error = message(error);
    failedBy = 'an error';
    try {
      await session.end();
    } catch {
      failedBy = 'an error, after the session had ended';
    }
  } finally {
    ending.detach();
    hitSource?.cancel();
    loaded()?.close();
    panel.remove();
    canvas.remove();
  }

  const combos: ComboMeasure[] = [];
  for (const [name, measured] of buckets) {
    const [d, c] = name.split('/') as [Delegate, Cadence];
    combos.push({
      delegate: d,
      cadence: c,
      frames: measured.times.length,
      frame: timing(measured.times),
      inferences: measured.inferences,
      handFrames: measured.handFrames,
      readback: timing(measured.readback),
      inference: timing(measured.inference),
    });
  }
  result.combos = combos;
  result.handsOff = { frames: off.length, frame: timing(off) };
  if (depthMeasure) {
    depthMeasure.cost = timing(depthCost);
    depthMeasure.wristSamples = wrist.length;
    depthMeasure.wristM = timing(wrist);
    depthMeasure.indexTipSamples = indexTip.length;
    depthMeasure.indexTipM = timing(indexTip);
    result.depth = depthMeasure.usage ? depthMeasure : null;
  }
  result.seconds = (performance.now() - started) / 1000;
  result.endedBy = failedBy ?? ending.endedBy();
  return result;
}
