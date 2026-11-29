import { NeutralToneMapping, WebGPURenderer, type PerspectiveCamera } from 'three/webgpu';
import {
  OIDNDenoiser,
  WebGPUPathTracer,
  type OIDNDenoiserOptions,
  type SampleCounts,
} from 'three-gpu-pathtracer/webgpu';
import { checkpoints } from './measure';
import type { TraceScene } from './traceScene';
import { latestWins } from '../scope/scope';

export type Weights = 'small' | 'default';

export interface DenoiserSource {
  weights: Weights;
  bytes: number;
  seconds: number;
  initUNetFromURL: OIDNDenoiserOptions['initUNetFromURL'];
}

export interface TraceSettings {
  width: number;
  height: number;
  samples: number;
  bounces: number;
  megakernel?: boolean;
  denoiser?: DenoiserSource | undefined;
}

export const SAMPLE_TARGET = 256;
export const BOUNCES = 8;

export type TraceStage = 'building' | 'compiling' | 'rendering' | 'denoising';

export interface TraceProgress {
  stage: TraceStage;
  samples: number;
  average: number;
  done: boolean;
}

export interface TraceCheckpoint {
  samples: number;
  denoised: boolean;
  reached: number;
  ready: number;
}

const DENOISERS = new Map<Weights, Promise<DenoiserSource>>();

async function forgottenIfItFails(weights: Weights, loading: Promise<DenoiserSource>) {
  try {
    await loading;
  } catch {
    DENOISERS.delete(weights);
  }
}

export function loadDenoiser(
  weights: Weights = 'small',
  now: () => number = () => performance.now(),
): Promise<DenoiserSource> {
  let loading = DENOISERS.get(weights);
  if (!loading) {
    loading = (async () => {
      const started = now();
      const { WEIGHTS, initUNetFromBuffer } = await import('./render-denoise');
      const response = await fetch(WEIGHTS[weights]);
      if (!response.ok) throw new Error(`the denoiser's weights: HTTP ${response.status}`);
      const file = await response.arrayBuffer();
      return {
        weights,
        bytes: file.byteLength,
        seconds: (now() - started) / 1000,
        initUNetFromURL: (_url: string, backend: { device: GPUDevice }, options: object) =>
          initUNetFromBuffer(file.slice(0), backend, options),
      };
    })();
    DENOISERS.set(weights, loading);
    void forgottenIfItFails(weights, loading);
  }
  return loading;
}

export class Trace {
  private readonly tracer: WebGPUPathTracer;
  private denoiser: OIDNDenoiser | undefined;
  private readonly frames = latestWins();
  private stopped = false;
  private finishing = false;
  private ahead: number[] = [];
  private pending: number | undefined;
  private handled = 0;
  private reachedAt: number | undefined;
  private last: TraceProgress = { stage: 'building', samples: 0, average: 0, done: false };
  lost: string | undefined;
  denoiseError: string | undefined;
  onCheckpoint: ((checkpoint: TraceCheckpoint) => void) | undefined;

  private constructor(
    private readonly renderer: WebGPURenderer,
    readonly settings: TraceSettings,
    private readonly now: () => number,
  ) {
    const tracer = new WebGPUPathTracer(renderer);
    if (settings.megakernel)
      (tracer as unknown as { useMegakernel?(on: boolean): void }).useMegakernel?.(true);
    renderer.onDeviceLost = (info) => {
      this.lost = info.message || info.reason || 'no reason given';
      this.stop();
    };
    tracer.maxSamples = settings.samples;
    tracer.maxBounces = settings.bounces;
    tracer.dynamicLowRes = false;
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    tracer.synchronizeRenderSize = false;
    tracer.setSize(settings.width, settings.height);
    tracer.asyncCompile = true;
    tracer.addEventListener('progress', (event) => {
      if (event.stage === 'denoising' || this.denoiser?.running) {
        this.reachedAt ??= this.now();
        this.last = { ...this.last, stage: 'denoising' };
        if (event.stage === 'denoising') return;
      }
      const samples: SampleCounts | undefined = event.samples;
      const min = Math.floor(samples?.min ?? 0);
      if (event.stage === 'rendering' && min >= tracer.maxSamples) this.reachedAt ??= this.now();
      this.last = {
        stage: this.denoiser?.running ? 'denoising' : event.stage,
        samples: min,
        average: samples?.avg ?? 0,
        done: this.last.done,
      };
    });
    tracer.addEventListener('complete', () => {
      this.pending = tracer.maxSamples;
    });
    this.tracer = tracer;
    if (settings.denoiser) {
      const denoiser = new OIDNDenoiser({
        initUNetFromURL: settings.denoiser.initUNetFromURL,
        auxWeightsUrl: settings.denoiser.weights,
      });
      denoiser.addEventListener('error', ({ error }) => this.dropDenoiser(error));
      tracer.setDenoiser(denoiser);
      this.denoiser = denoiser;
    }
  }

  static async create(
    canvas: HTMLCanvasElement,
    settings: TraceSettings,
    now: () => number = () => performance.now(),
  ): Promise<Trace> {
    const renderer = new WebGPURenderer({
      canvas,
      alpha: true,
      antialias: false,
      trackTimestamp: true,
    });
    await renderer.init();
    renderer.setPixelRatio(1);
    renderer.setSize(settings.width, settings.height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = NeutralToneMapping;
    return new Trace(renderer, settings, now);
  }

  get progress(): TraceProgress {
    return this.last;
  }

  get denoised(): boolean {
    return this.denoiser !== undefined;
  }

  private dropDenoiser(error: unknown) {
    this.denoiseError = error instanceof Error ? error.message : String(error);
    const failed = this.denoiser;
    this.denoiser = undefined;
    this.tracer.setDenoiser(null);
    failed?.dispose();
    if (this.finishing) return this.stop();
    this.ahead = checkpoints(this.settings.samples);
    this.tracer.maxSamples = this.ahead.shift()!;
    this.pending = undefined;
    this.reachedAt = undefined;
    this.handled = 0;
    this.last = { stage: 'rendering', samples: 0, average: 0, done: false };
  }

  start(built: TraceScene, camera: PerspectiveCamera) {
    this.renderer.toneMappingExposure = built.exposure;
    this.last = { stage: 'building', samples: 0, average: 0, done: false };
    this.ahead = checkpoints(this.settings.samples);
    this.tracer.maxSamples = this.ahead.shift()!;
    this.pending = undefined;
    this.reachedAt = undefined;
    this.handled = 0;
    this.finishing = false;
    this.tracer.pause = false;
    this.tracer.setScene(built.scene, camera);
    this.stopped = false;
    const frames = this.frames.start();
    const step = () => {
      if (this.stopped) return;
      this.tracer.renderSample();
      if (this.pending !== undefined) this.checkpoint(this.pending);
      if (!this.stopped) frames.frame(step);
    };
    frames.frame(step);
  }

  private checkpoint(samples: number) {
    this.pending = undefined;
    const ready = this.now();
    const reached = Math.min(this.reachedAt ?? ready, ready);
    this.reachedAt = undefined;
    this.handled = samples;
    this.onCheckpoint?.({ samples, denoised: this.denoiser !== undefined, reached, ready });
    const next = this.ahead.shift();
    if (this.finishing || next === undefined) {
      this.last = {
        ...this.last,
        stage: 'rendering',
        samples: Math.max(this.last.samples, samples),
        done: !this.finishing,
      };
      return this.stop();
    }
    this.last = { ...this.last, stage: 'rendering' };
    this.tracer.maxSamples = next;
  }

  async samples(): Promise<{ min: number; average: number }> {
    const counts = await this.tracer.getSampleCountsAsync();
    return { min: Math.floor(counts.min), average: counts.avg };
  }

  capture(target: CanvasRenderingContext2D) {
    this.tracer.renderSample();
    target.drawImage(this.renderer.domElement, 0, 0);
  }

  captureRaw(target: CanvasRenderingContext2D) {
    const tracer = this.tracer as unknown as { _denoiser: OIDNDenoiser | null };
    const denoiser = tracer._denoiser;
    tracer._denoiser = null;
    try {
      this.capture(target);
    } finally {
      tracer._denoiser = denoiser;
    }
  }

  finish() {
    if (this.stopped || this.finishing || this.lost !== undefined) return;
    const atTarget = this.pending !== undefined || this.denoiser?.running === true;
    if (
      !this.denoiser ||
      this.last.samples < 1 ||
      (!atTarget && this.handled === this.last.samples)
    )
      return this.stop();
    this.finishing = true;
    this.tracer.pause = true;
    if (!atTarget) this.tracer.maxSamples = this.last.samples;
  }

  stop() {
    this.stopped = true;
    this.finishing = false;
    this.tracer.pause = true;
    this.frames.end();
  }

  get running(): boolean {
    return !this.stopped && !this.finishing && !this.last.done && this.lost === undefined;
  }

  get settling(): boolean {
    return this.finishing && !this.stopped && this.lost === undefined;
  }

  dispose() {
    this.stop();
    this.tracer.dispose();
    void this.renderer.dispose();
  }
}
