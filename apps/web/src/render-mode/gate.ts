import type { HomeScene } from '../builder/buildHome';
import type { PlacementDraw } from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import type { FinishMaterials } from '../finishes/materials';
import type { EmitterSource } from '../lighting/lamps';
import { backdropColors, rigFor } from '../lighting/rig';
import {
  defaultView,
  sectionPlane,
  VIEW_BACKDROP,
  VIEW_KINDS,
  viewFrame,
  viewRig,
  viewVisibility,
  type NamedView,
} from '../views/named';
import {
  imageDifference,
  type Checkpoint,
  type ChunkSize,
  type GateContext,
  type ViewMeasurement,
} from './measure';
import {
  BOUNCES,
  loadDenoiser,
  SAMPLE_TARGET,
  Trace,
  type DenoiserSource,
  type TraceCheckpoint,
  type TraceSettings,
  type Weights,
} from './tracer';
import {
  buildTraceScene,
  frameCamera,
  paintBackdrop,
  traceFinishes,
  traceMeshes,
  whenTexturesArrived,
} from './traceScene';
import type { TraceInputs } from '../views/traceInputs';
import { createScope } from '../scope/scope';

export interface GateSettings extends TraceSettings {
  limit: number;
  views: readonly string[];
  weights: Weights | 'none';
}

const WEIGHT_CHOICES: readonly GateSettings['weights'][] = ['small', 'default', 'none'];

const whole = (value: string | null, fallback: number, min: number, max: number) => {
  const n = value === null ? NaN : Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function gateSettings(search: string): GateSettings {
  const params = new URLSearchParams(search);
  const size = /^(\d+)x(\d+)$/.exec(params.get('size') ?? '');
  return {
    width: whole(size?.[1] ?? null, 1920, 16, 3840),
    height: whole(size?.[2] ?? null, 1080, 16, 2160),
    samples: whole(params.get('samples'), SAMPLE_TARGET, 1, 4096),
    bounces: whole(params.get('bounces'), BOUNCES, 1, 32),
    limit: whole(params.get('limit'), 180, 5, 3600),
    megakernel: params.get('kernel') === 'mega',
    views: (params.get('views') ?? '')
      .split(',')
      .map((kind) => kind.trim())
      .filter((kind) => (VIEW_KINDS as readonly string[]).includes(kind)),
    weights: WEIGHT_CHOICES.find((choice) => choice === params.get('weights')) ?? 'small',
  };
}

export interface GateInputs {
  scene: HomeScene;
  furnitureFor(visibility: Visibility): readonly (PlacementDraw & EmitterSource)[];
  planColours: boolean;
  materials: FinishMaterials;
}

export const gateViews = (scene: HomeScene, only: readonly string[] = []): NamedView[] =>
  VIEW_KINDS.filter((kind) => only.length === 0 || only.includes(kind)).flatMap(
    (kind) => defaultView(scene, kind) ?? [],
  );

export function viewInputs(inputs: GateInputs, view: NamedView): TraceInputs {
  const visibility = viewVisibility(inputs.scene, view);
  return {
    scene: inputs.scene,
    placements: inputs.furnitureFor(visibility),
    visibility,
    planColours: inputs.planColours,
    rig: { ...rigFor(viewRig(view)), backdrop: VIEW_BACKDROP },
    eye: view.kind === 'eye',
    plane: view.kind === 'section' ? sectionPlane(inputs.scene, view) : undefined,
    ground: true,
    materials: inputs.materials,
  };
}

export interface GateStatus {
  view: string;
  text: string;
  backdrop: string;
}

export interface GateResult {
  measurement: ViewMeasurement;
  image?: Blob;
  raw?: Blob;
  imageSamples?: number;
}

const pauses = createScope();
const pause = (ms: number) => pauses.sleep(ms);
const now = () => performance.now() / 1000;

async function measureView(
  trace: Trace,
  settings: GateSettings,
  inputs: GateInputs,
  view: NamedView,
  onStatus: (status: GateStatus) => void,
  signal: AbortSignal,
): Promise<GateResult> {
  const traced = viewInputs(inputs, view);
  const { top } = backdropColors(traced.rig.backdrop, traced.eye);
  const say = (text: string, backdrop = top) => onStatus({ view: view.kind, text, backdrop });
  say('Loading textures');
  const meshes = traceMeshes(traced);
  await whenTexturesArrived(traced.materials, traceFinishes(meshes));
  const started = now();
  const built = buildTraceScene(traced, meshes);
  const camera = frameCamera(viewFrame(inputs.scene, view), settings.width / settings.height);
  say('Building the scene', built.backdrop);
  await pause(30);
  const measurement: ViewMeasurement = {
    view: view.kind,
    meshes: built.meshes,
    triangles: built.triangles,
    lamps: built.lamps,
    buildSeconds: 0,
    firstSampleSeconds: undefined,
    checkpoints: [],
    samples: 0,
    seconds: 0,
    timedOut: false,
    denoised: trace.denoised,
  };
  const canvas = () => {
    const kept = document.createElement('canvas');
    kept.width = settings.width;
    kept.height = settings.height;
    const context = kept.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('no 2D canvas');
    return { kept, context };
  };
  const denoisedImage = canvas();
  const rawImage = canvas();
  const compared = canvas();
  const capture = (
    image: ReturnType<typeof canvas>,
    draw: (context: CanvasRenderingContext2D) => void,
  ) => {
    image.context.clearRect(0, 0, image.kept.width, image.kept.height);
    draw(image.context);
    const { kept, context } = compared;
    context.fillStyle = top;
    context.fillRect(0, 0, kept.width, kept.height);
    context.drawImage(image.kept, 0, 0);
    return context.getImageData(0, 0, kept.width, kept.height).data;
  };
  let traceStart = now();
  let before: { raw: Uint8ClampedArray; denoised?: Uint8ClampedArray } | undefined;
  let kept = 0;
  trace.onCheckpoint = ({ samples, denoised, reached, ready }: TraceCheckpoint) => {
    const raw = capture(rawImage, (context) => trace.captureRaw(context));
    const clean = denoised
      ? capture(denoisedImage, (context) => trace.capture(context))
      : undefined;
    const point: Checkpoint = { samples, seconds: reached / 1000 - traceStart };
    if (before) point.raw = imageDifference(before.raw, raw);
    if (clean)
      point.denoised = {
        seconds: ready / 1000 - traceStart,
        ...(before?.denoised && { change: imageDifference(before.denoised, clean) }),
      };
    measurement.checkpoints.push(point);
    before = { raw, ...(clean && { denoised: clean }) };
    kept = samples;
  };
  try {
    trace.start(built, camera);
    traceStart = now();
    measurement.buildSeconds = traceStart - started;
    for (;;) {
      await pause(200);
      if (signal.aborted) throw new DOMException('stopped', 'AbortError');
      if (trace.lost !== undefined)
        throw new Error(`the browser took the graphics device away (${trace.lost})`);
      const elapsed = now() - traceStart;
      const { stage, done } = trace.progress;
      const samples =
        stage === 'rendering' || stage === 'denoising' ? (await trace.samples()).min : 0;
      if (samples >= 1 && measurement.firstSampleSeconds === undefined)
        measurement.firstSampleSeconds = elapsed;
      measurement.samples = samples;
      measurement.seconds = elapsed;
      say(
        stage === 'denoising'
          ? `Denoising at ${samples} of ${settings.samples} samples, ${elapsed.toFixed(0)} s`
          : stage === 'rendering'
            ? `${samples} of ${settings.samples} samples, ${elapsed.toFixed(0)} s`
            : stage === 'compiling'
              ? `Compiling the tracer, ${elapsed.toFixed(0)} s`
              : `Building the scene, ${elapsed.toFixed(0)} s`,
        built.backdrop,
      );
      if (done) {
        measurement.samples = Math.max(samples, kept);
        measurement.seconds = measurement.checkpoints.at(-1)?.denoised?.seconds ?? elapsed;
        break;
      }
      if (elapsed > settings.limit) {
        measurement.timedOut = true;
        break;
      }
    }
    trace.stop();
    if (trace.denoiseError !== undefined) {
      measurement.denoiseError = trace.denoiseError;
      measurement.denoised = trace.denoised;
    }
    if (kept === 0) return { measurement };
    const png = (image: ReturnType<typeof canvas>) => {
      const { kept, context } = compared;
      paintBackdrop(context, built.backdropColors);
      context.drawImage(image.kept, 0, 0);
      return new Promise<Blob | null>((resolve) => kept.toBlob(resolve, 'image/png'));
    };
    const image = await png(measurement.denoised ? denoisedImage : rawImage);
    const raw = measurement.denoised ? await png(rawImage) : null;
    return {
      measurement,
      imageSamples: kept,
      ...(image && { image }),
      ...(raw && { raw }),
    };
  } finally {
    trace.onCheckpoint = undefined;
    trace.stop();
    built.dispose();
  }
}

export interface GateDenoiser {
  source: DenoiserSource | undefined;
  text: string;
}

export async function gateDenoiser(
  weights: GateSettings['weights'],
  load: (weights: Weights) => Promise<DenoiserSource> = loadDenoiser,
): Promise<GateDenoiser> {
  if (weights === 'none') return { source: undefined, text: 'none (`&weights=none`): raw stills' };
  try {
    const source = await load(weights);
    return {
      source,
      text: `${weights} weights, ${(source.bytes / 1000).toFixed(1)} kB, downloaded with its code in ${source.seconds.toFixed(1)} s`,
    };
  } catch (error) {
    return {
      source: undefined,
      text: `${weights} weights not loaded (${error instanceof Error ? error.message : String(error)}): raw stills`,
    };
  }
}

export async function runGate(
  host: HTMLElement,
  settings: GateSettings,
  inputs: GateInputs,
  denoiser: DenoiserSource | undefined,
  on: { status(status: GateStatus): void; result(result: GateResult): void },
  signal: AbortSignal,
): Promise<void> {
  for (const view of gateViews(inputs.scene, settings.views)) {
    if (signal.aborted) return;
    const canvas = document.createElement('canvas');
    canvas.width = settings.width;
    canvas.height = settings.height;
    host.replaceChildren(canvas);
    let trace: Trace | undefined;
    try {
      trace = await Trace.create(canvas, { ...settings, denoiser });
      on.result(await measureView(trace, settings, inputs, view, on.status, signal));
    } catch (error) {
      if (signal.aborted) return;
      on.result({
        measurement: {
          view: view.kind,
          meshes: 0,
          triangles: 0,
          lamps: 0,
          buildSeconds: 0,
          firstSampleSeconds: undefined,
          checkpoints: [],
          samples: 0,
          seconds: 0,
          timedOut: false,
          denoised: denoiser !== undefined,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    } finally {
      trace?.dispose();
    }
  }
  host.replaceChildren();
}

const NO_ADAPTER = 'none';

export async function graphicsNames(): Promise<Pick<GateContext, 'adapter' | 'graphics'>> {
  let adapter = NO_ADAPTER;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    const found = (await gpu?.requestAdapter()) as
      { info?: Record<string, unknown>; isFallbackAdapter?: boolean } | null | undefined;
    if (found) {
      const info = found.info ?? {};
      const names = ['vendor', 'architecture', 'device', 'description']
        .map((key) => info[key])
        .filter((value) => typeof value === 'string' && value !== '');
      const software = info.isFallbackAdapter === true || found.isFallbackAdapter === true;
      adapter = `${names.join(', ') || 'unnamed'}${software ? ' (software)' : ''}`;
    }
  } catch {
    adapter = NO_ADAPTER;
  }
  let graphics = 'unknown';
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
  if (gl) {
    const names = gl.getExtension('WEBGL_debug_renderer_info');
    graphics = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return { adapter, graphics };
}

async function gzippedBytes(body: ReadableStream<Uint8Array>): Promise<number> {
  const gzip = new CompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>;
  return (await new Response(body.pipeThrough(gzip)).arrayBuffer()).byteLength;
}

export async function chunkSize(name: string): Promise<ChunkSize | undefined> {
  const file = new RegExp(`/${name}-[\\w-]+\\.(js|css)$`);
  const entries = performance
    .getEntriesByType('resource')
    .filter(
      (entry): entry is PerformanceResourceTiming =>
        entry.entryType === 'resource' && file.test(new URL(entry.name).pathname),
    );
  const served = entries.reduce((sum, entry) => sum + (entry.encodedBodySize || 0), 0);
  if (served === 0) return undefined;
  const decoded = entries.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0);
  const encodings = [
    ...new Set(
      entries.map((entry) => (entry as { contentEncoding?: string }).contentEncoding || ''),
    ),
  ].filter((name) => name !== '');
  let gzip: number | undefined;
  try {
    const sizes = await Promise.all(
      entries.map(async (entry) => {
        const response = await fetch(entry.name, { cache: 'force-cache' });
        if (!response.ok || !response.body) throw new Error(String(response.status));
        return gzippedBytes(response.body);
      }),
    );
    gzip = sizes.reduce((sum, size) => sum + size, 0);
  } catch {
    gzip = undefined;
  }
  return { served, decoded, encoding: encodings.join(', ') || undefined, gzip };
}

export async function releaseCommit(signal: AbortSignal): Promise<string | undefined> {
  try {
    const response = await fetch('/api/health/live', { signal });
    const live: unknown = await response.json();
    const commit = (live as { commit?: unknown } | null)?.commit;
    return typeof commit === 'string' ? commit : undefined;
  } catch {
    return undefined;
  }
}
