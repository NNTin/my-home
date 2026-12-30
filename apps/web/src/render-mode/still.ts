import type { PerspectiveCamera } from 'three';
import { latestWins, type Scope } from '../scope/scope';
import {
  loadDenoiser,
  SAMPLE_TARGET,
  Trace,
  type DenoiserSource,
  type TraceCheckpoint,
  type TraceProgress,
  type Weights,
} from './tracer';
import {
  buildTraceScene,
  paintBackdrop,
  traceFinishes,
  traceMeshes,
  whenTexturesArrived,
  type TraceScene,
} from './traceScene';
import type { TraceInputs } from '../views/traceInputs';
import { gpuPower, graphicsNow, type Graphics, type GpuPower } from '../graphics/settings';

export const STILL_MAX_WIDTH = 1920;

export interface StillSettings {
  samples: number;
  bounces: number;
  weights: Weights | undefined;
  maxWidth: number;
  power: { powerPreference?: GpuPower };
}

export const stillSettings = (graphics: Graphics): StillSettings => ({
  samples: graphics.renderSamples,
  bounces: graphics.renderBounces,
  weights: graphics.denoiser === 'off' ? undefined : graphics.denoiser,
  maxWidth: graphics.renderWidth,
  power: gpuPower(graphics.gpu),
});

export const DENOISER_OFF = 'the denoiser is off in the graphics settings';

export function stillSize(
  width: number,
  height: number,
  maxWidth = STILL_MAX_WIDTH,
): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / Math.max(1, width));
  return {
    width: Math.max(16, Math.floor(width * scale)),
    height: Math.max(16, Math.floor(height * scale)),
  };
}

export interface StillProgress extends TraceProgress {
  target: number;
  seconds: number;
  running: boolean;
  settling: boolean;
  denoised: number;
  undenoised?: string;
  failed?: string;
}

export const NO_PROGRESS: StillProgress = {
  stage: 'building',
  samples: 0,
  average: 0,
  done: false,
  target: SAMPLE_TARGET,
  seconds: 0,
  running: true,
  settling: false,
  denoised: 0,
};

export interface StillParts {
  meshes: typeof traceMeshes;
  texturesArrived: typeof whenTexturesArrived;
  build: typeof buildTraceScene;
  createTrace: typeof Trace.create;
  loadDenoiser: (weights: Weights) => Promise<DenoiserSource>;
  settings: () => StillSettings;
}

const PARTS: StillParts = {
  meshes: traceMeshes,
  texturesArrived: whenTexturesArrived,
  build: buildTraceScene,
  createTrace: (canvas, settings) => Trace.create(canvas, settings),
  loadDenoiser: (weights) => loadDenoiser(weights),
  settings: () => stillSettings(graphicsNow(false)),
};

export class Still {
  private trace: Trace | undefined;
  private built: TraceScene | undefined;
  private size = '';
  private readonly runs = latestWins();
  private shown: Scope | undefined;
  private traced: Scope | undefined;
  private queue: Promise<void> = Promise.resolve();
  private startedAt = 0;
  private endedAt: number | undefined;
  private failed: string | undefined;
  private halted = false;
  private disposed = false;
  private readonly shownImage = document.createElement('canvas');
  private denoised = 0;
  private undenoised: string | undefined;

  constructor(
    private readonly host: HTMLElement,
    private readonly now: () => number = () => performance.now(),
    private readonly parts: StillParts = PARTS,
  ) {}

  show(inputs: TraceInputs, view: { camera: PerspectiveCamera; width: number; height: number }) {
    const run = this.runs.start();
    this.shown = run;
    this.halted = false;
    this.trace?.stop();
    this.host.style.visibility = 'hidden';
    this.showDenoised(false);
    this.queue = this.inTurn(this.queue, run, inputs, view);
  }

  private async inTurn(
    before: Promise<void>,
    run: Scope,
    inputs: TraceInputs,
    view: { camera: PerspectiveCamera; width: number; height: number },
  ) {
    await before;
    try {
      if (!run.ended) await this.begin(run, inputs, view);
    } catch (error) {
      this.failed = error instanceof Error ? error.message : String(error);
    }
  }

  private async denoiserIfItLoads(weights: Weights | undefined) {
    if (weights === undefined) {
      this.undenoised = DENOISER_OFF;
      return undefined;
    }
    try {
      return await this.parts.loadDenoiser(weights);
    } catch (error) {
      this.undenoised = error instanceof Error ? error.message : String(error);
      return undefined;
    }
  }

  private async begin(
    run: Scope,
    inputs: TraceInputs,
    view: { camera: PerspectiveCamera; width: number; height: number },
  ) {
    const { parts } = this;
    const meshes = parts.meshes(inputs);
    const drop = () => {
      for (const mesh of meshes) mesh.geometry.dispose();
    };
    this.undenoised = undefined;
    const settings = parts.settings();
    const denoiser = this.denoiserIfItLoads(settings.weights);
    await parts.texturesArrived(inputs.materials, traceFinishes(meshes));
    if (run.ended) return drop();
    const size = stillSize(view.width, view.height, settings.maxWidth);
    const key = [
      size.width,
      size.height,
      settings.samples,
      settings.bounces,
      settings.weights,
    ].join(' ');
    if (!this.trace || this.size !== key || this.trace.lost !== undefined) {
      this.trace?.dispose();
      this.trace = undefined;
      this.built?.dispose();
      this.built = undefined;
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      this.shownImage.width = size.width;
      this.shownImage.height = size.height;
      this.host.replaceChildren(canvas, this.shownImage);
      const made = await parts.createTrace(canvas, {
        ...size,
        samples: settings.samples,
        bounces: settings.bounces,
        denoiser: await denoiser,
        ...settings.power,
      });
      if (this.disposed) {
        made.dispose();
        return drop();
      }
      this.trace = made;
      this.size = key;
      if (run.ended) return drop();
    }
    const built = parts.build(inputs, meshes);
    this.host.style.background = '';
    const trace = this.trace;
    trace.onCheckpoint = (checkpoint) => this.checkpoint(trace, run, checkpoint);
    const building = trace.start(built, view.camera);
    this.built?.dispose();
    this.built = built;
    this.traced = run;
    this.startedAt = this.now();
    this.endedAt = undefined;
    this.failed = undefined;
    await building;
  }

  private checkpoint(trace: Trace, shown: Scope, checkpoint: TraceCheckpoint) {
    if (shown !== this.shown || trace !== this.trace) return;
    if (!checkpoint.denoised) return this.showDenoised(false);
    const context = this.shownImage.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, this.shownImage.width, this.shownImage.height);
    trace.capture(context);
    this.denoised = checkpoint.samples;
    this.showDenoised(true);
  }

  private showDenoised(on: boolean) {
    if (!on) this.denoised = 0;
    this.shownImage.style.visibility = on ? '' : 'hidden';
    const traced = this.host.firstElementChild;
    if (traced instanceof HTMLElement && traced !== this.shownImage)
      traced.style.visibility = on ? 'hidden' : '';
  }

  progress(): StillProgress {
    const { trace, built } = this;
    if (this.failed !== undefined) return { ...NO_PROGRESS, running: false, failed: this.failed };
    if (!trace || !built || this.traced !== this.shown)
      return this.halted ? { ...NO_PROGRESS, running: false } : NO_PROGRESS;
    if (trace.lost !== undefined)
      return {
        ...NO_PROGRESS,
        ...trace.progress,
        target: trace.settings.samples,
        seconds: 0,
        running: false,
        failed: trace.lost,
      };
    const { progress, running, settling } = trace;
    if (!trace.denoised && this.denoised > 0) this.showDenoised(false);
    const undenoised = trace.denoised
      ? undefined
      : (trace.denoiseError ?? this.undenoised ?? 'no denoiser');
    if (progress.samples >= 1) {
      this.host.style.background = built.backdrop;
      this.host.style.visibility = '';
    }
    if (!running) this.endedAt ??= this.now();
    return {
      ...progress,
      target: trace.settings.samples,
      seconds: ((this.endedAt ?? this.now()) - this.startedAt) / 1000,
      running,
      settling,
      denoised: this.denoised,
      ...(undenoised !== undefined && { undenoised }),
    };
  }

  stop() {
    this.runs.end();
    this.halted = true;
    if (this.trace && this.traced === this.shown) this.trace.finish();
    else this.trace?.stop();
  }

  get hasImage(): boolean {
    return (
      this.trace !== undefined &&
      this.built !== undefined &&
      this.traced === this.shown &&
      this.trace.progress.samples >= 1
    );
  }

  async image(): Promise<Blob> {
    const { trace, built } = this;
    if (!trace || !built || !this.hasImage) throw new Error('nothing is traced yet');
    const canvas = document.createElement('canvas');
    canvas.width = trace.settings.width;
    canvas.height = trace.settings.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2D canvas');
    paintBackdrop(context, built.backdropColors);
    if (this.denoised > 0) context.drawImage(this.shownImage, 0, 0);
    else trace.capture(context);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('the canvas gave no image');
    return blob;
  }

  dispose() {
    this.disposed = true;
    this.runs.end();
    this.trace?.dispose();
    this.trace = undefined;
    this.built?.dispose();
    this.built = undefined;
    this.host.replaceChildren();
  }
}
