import { fetchHomes } from '../../../api';
import type { Scope } from '../../../scope/scope';
import { loadLocateStart } from '../../../walk/walkSession';
import { arHome } from '../ar-home';
import { startArView } from '../ar-view';
import { fetchTrajectoryReferences } from '../xr-trajectory';
import { centralBox } from './pixels';
import { message, type FromWorker, type Loaded, type ToWorker } from './types';
import urls from 'virtual:object-models';

export interface SelfCheck {
  ok: boolean;
  lines: string[];
}

const LOAD_MS = 180_000;
const STEP_MS = 120_000;
const VIEW_MS = 45_000;
const VIEW_SIZE = { width: 540, height: 1170 };
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const NAMES: Record<Loaded['name'], string> = {
  detector: 'detector',
  segmenter: 'MagicTouch',
  embedder: 'embedder',
  edgetam: 'EdgeTAM',
};

const ms = (value: number | null) => (value === null ? 'no time' : `${Math.round(value)} ms`);

export function testPicture(width = 320, height = 240): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const inside = Math.abs(x - width / 2) < width / 5 && Math.abs(y - height / 2) < height / 4;
      const value = inside ? 40 : 150 + Math.round((x * 80) / width);
      data.set([value, value, inside ? 60 : value, 255], (y * width + x) * 4);
    }
  return new ImageData(data, width, height);
}

export function perspective(fovY: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(fovY / 2);
  const range = near - far;
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) / range,
    -1,
    0,
    0,
    (2 * far * near) / range,
    0,
  ];
}

function asker(worker: Worker, scope: Scope) {
  let waiting: ((answer: FromWorker) => void) | null = null;
  const give = (answer: FromWorker) => {
    const take = waiting;
    waiting = null;
    take?.(answer);
  };
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => give(data);
  worker.onerror = (event) =>
    give({ type: 'failed', id: -1, step: 'worker', error: event.message || 'it stopped' });
  return (request: ToWorker, mostMs: number, transfer: Transferable[] = []) =>
    new Promise<FromWorker>((resolve) => {
      const giveUp = scope.after(mostMs, () =>
        give({
          type: 'failed',
          id: -1,
          step: request.type,
          error: `no answer in ${mostMs / 1000} s`,
        }),
      );
      waiting = (answer) => {
        giveUp();
        resolve(answer);
      };
      worker.postMessage(request, transfer);
    });
}

const pixels = (image: ImageData) => {
  const data = image.data.buffer.slice(0);
  return { image: { width: image.width, height: image.height, data }, transfer: [data] };
};

async function modelsRun(scope: Scope): Promise<SelfCheck> {
  const worker = new Worker(new URL('./objects-worker.ts', import.meta.url), { type: 'module' });
  scope.onEnd(() => worker.terminate());
  const ask = asker(worker, scope);
  const lines: string[] = [];
  let ok = true;
  const say = (passed: boolean, line: string) => {
    ok &&= passed;
    lines.push(`- ${line}${passed ? '' : ' (FAILED)'}`);
  };
  const loaded = await ask({ type: 'load', urls }, LOAD_MS);
  if (loaded.type !== 'loaded') {
    say(
      false,
      `models in the worker: not loaded (${loaded.type === 'failed' ? loaded.error : loaded.type})`,
    );
    return { ok, lines };
  }
  for (const { name, how, ms: took, error } of loaded.models)
    say(
      error === null,
      `${NAMES[name]} in the worker: ${error ?? `on ${how}, ready in ${ms(took)}`}`,
    );
  const picture = testPicture();
  const first = pixels(picture);
  const detected = await ask(
    { type: 'detect', id: 1, image: first.image },
    STEP_MS,
    first.transfer,
  );
  say(
    detected.type === 'detected',
    `detector on a test picture: ${detected.type === 'detected' ? `${ms(detected.ms)}, ${detected.found.length} objects` : detected.type === 'failed' ? detected.error : detected.type}`,
  );
  const second = pixels(picture);
  const masked = await ask(
    { type: 'mask', id: 2, image: second.image, box: centralBox() },
    STEP_MS,
    second.transfer,
  );
  const mask = masked.type === 'masked' ? masked : null;
  say(
    mask !== null && mask.coverage !== null && (mask.dimensions ?? 0) > 0,
    `MagicTouch on a test picture: ${mask ? `mask in ${ms(mask.maskMs)}, covering ${mask.coverage === null ? 'nothing' : `${Math.round(mask.coverage * 100)} %`}; vector of ${mask.dimensions ?? 0} numbers in ${ms(mask.embedMs)}` : masked.type === 'failed' ? masked.error : masked.type}`,
  );
  const third = pixels(picture);
  const segmented = await ask(
    { type: 'edgetam', id: 3, image: third.image, box: centralBox() },
    STEP_MS,
    third.transfer,
  );
  const segment = segmented.type === 'segmented' ? segmented : null;
  say(
    segment !== null && segment.coverage !== null,
    `EdgeTAM on a test picture: ${segment ? `encoder ${ms(segment.encoderMs)}, decoder ${ms(segment.decoderMs)}, covering ${segment.coverage === null ? 'nothing' : `${Math.round(segment.coverage * 100)} %`}` : segmented.type === 'failed' ? segmented.error : segmented.type}`,
  );
  worker.terminate();
  return { ok, lines };
}

async function homeId(scope: Scope): Promise<string> {
  const saved = loadLocateStart()?.homeId;
  if (saved) return saved;
  const [first] = (await fetchHomes(scope.signal)).items;
  if (!first) throw new Error('no home here');
  return first.id;
}

async function viewDraws(scope: Scope): Promise<SelfCheck> {
  const label = 'the home as Walk draws it, outside AR';
  try {
    const references = await fetchTrajectoryReferences(await homeId(scope), scope.signal);
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) throw new Error('no WebGL2 here');
    const { home, placements, overrides } = references;
    const view = startArView(gl, canvas, arHome(home, placements, overrides));
    scope.onEnd(() => view.dispose());
    const room = home.rooms[0];
    const level = home.levels.find(({ id }) => id === room?.levelId);
    const outline = room?.outline ?? [];
    const centre = (axis: 'x' | 'z') =>
      outline.reduce((sum, point) => sum + point[axis].value, 0) / (outline.length || 1);
    const eye = [...IDENTITY];
    eye.splice(12, 3, centre('x'), (level?.elevation.value ?? 0) + 1.5, centre('z'));
    view.frame.view = {
      projection: perspective(1, VIEW_SIZE.width / VIEW_SIZE.height, 0.1, 100),
      matrix: eye,
    };
    view.frame.toHome = IDENTITY;
    const from = performance.now();
    let drawn = 0;
    let first: number | null = null;
    while (drawn < 3 && performance.now() - from < VIEW_MS && !scope.ended) {
      if (view.render(performance.now() / 1000, { framebuffer: null, ...VIEW_SIZE })) {
        drawn++;
        first ??= performance.now() - from;
      }
      await scope.sleep(50);
    }
    view.dispose();
    if (first === null) throw new Error(`nothing drawn in ${VIEW_MS / 1000} s`);
    return { ok: true, lines: [`- ${label}: first frame after ${(first / 1000).toFixed(1)} s`] };
  } catch (error) {
    return { ok: false, lines: [`- ${label}: ${message(error)} (FAILED)`] };
  }
}

export async function selfCheck(scope: Scope): Promise<SelfCheck> {
  const view = await viewDraws(scope);
  const models = await modelsRun(scope);
  return { ok: view.ok && models.ok, lines: [...view.lines, ...models.lines] };
}
