import { createScope, latestWins, realClock as scopeClock, type Runs } from '../scope/scope';
import { viewerRenders } from './renderCount';
import { sceneSteps, type SceneSteps } from '../loading/sceneSteps';
import type { Quality } from './setting';
import { movingShadeGate } from './movingShade';
import { stillReport, type StillReport } from './stillReport';

export type Tier = 'fast' | 'beautiful';

export type FrameState = 'moving' | 'settled';

export type StepDown = Quality | 'movingOcclusion';

export const SETTLE_MS = 200;

export const RECENT_MS = 3000;

const SAMPLES = 240;

export const STEP_DOWN_FRAMES = 30;
export const SLOW_FRAME_MS = 40;
export const SLOW_REFINE_MS = 1000;

const INTERACTIVE = new Set(['walk', 'orbit', 'drag', 'measure', 'cut', 'view', 'curtains']);

export interface FrameReport {
  drawCalls: number;
  triangles: number;
  programs: number;
  compiles: number;
  compiled: boolean;
  lateLinks: readonly string[];
  textures: number;
  textureFiles: number;
  textureFailures: number;
  shadowLights: number;
  litLamps: number;
  lampChanges: number;
  lampOutput: number;
  lightsAtEye: number;
  sunLight: number;
  environmentLight: number;
  exposure: number;
}

export interface PerfData extends FrameReport, StillReport {
  setting: Quality;
  tier: Tier;
  state: FrameState;
  frames: number;
  compileRuns: number;
  heldFrames: number;
  recentDrawCalls: number;
  recentFrames: number;
  medianFrameMs: number | undefined;
  p95FrameMs: number | undefined;
  refinedFrameMs: number | undefined;
  refinedFrames: number;
  beautifulReady: boolean;
  steppedDown: Quality | undefined;
  stepsDown: readonly StepDown[];
  viewerRenders: number;
  sceneSteps: SceneSteps;
}

export interface GovernorLoop {
  onChange(state: FrameState, tier: Tier): void;
  framePending(): boolean;
  requestFrame?(): void;
  beforeRefine?(): void;
  beforeSettle?(): boolean;
  onStill?(): void;
  onStepDown?(step: StepDown): void;
  whenDrawn?(done: () => void): void;
}

export interface GovernorClock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

const realClock: GovernorClock = { now: () => performance.now(), ...scopeClock };

const percentile = (sorted: number[], p: number) =>
  sorted.length === 0
    ? undefined
    : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

export class FrameGovernor {
  private setting: Quality = 'fast';
  private stepped: Quality | undefined;
  private ready = false;
  private frameState: FrameState = 'moving';
  private readonly sources = new Set<string>();
  private readonly settling: Runs;
  private lastFrameAt: number | undefined;
  private lastCounted = false;
  private readonly times: number[] = [];
  private run: number[] = [];
  private readonly shade = movingShadeGate(STEP_DOWN_FRAMES);
  private shadedMoving = false;
  private steps: StepDown[] = [];
  private frames = 0;
  private compileRuns = 0;
  private heldFrames = 0;
  private refining = false;
  private owed = false;
  private ambient = false;
  private forced = false;
  private waiting: 'frame' | 'gpu' | undefined;
  private cuts = 0;
  private drawing: { tier: Tier; at: number; refined: boolean; ambient?: true } | undefined;
  private readonly draws = latestWins();
  private shown: Tier = 'fast';
  private refinedMs: number | undefined;
  private refinedCount = 0;
  private recent: { at: number; drawCalls: number }[] = [];
  private last: FrameReport = {
    drawCalls: 0,
    triangles: 0,
    programs: 0,
    compiles: 0,
    compiled: false,
    lateLinks: [],
    textures: 0,
    textureFiles: 0,
    textureFailures: 0,
    shadowLights: 0,
    litLamps: 0,
    lampChanges: 0,
    lampOutput: 0,
    lightsAtEye: 0,
    sunLight: 0,
    environmentLight: 0,
    exposure: 0,
  };
  private loop: GovernorLoop | undefined;
  readonly clock: GovernorClock;
  private stepDown: boolean;

  constructor(clock: GovernorClock = realClock, options: { stepDown?: boolean } = {}) {
    this.clock = clock;
    this.settling = latestWins(() => createScope(clock));
    this.stepDown = options.stepDown ?? true;
  }

  attach(loop: GovernorLoop) {
    this.loop = loop;
    return () => {
      if (this.loop === loop) this.loop = undefined;
    };
  }

  setSetting(setting: Quality) {
    if (setting === this.setting) return;
    this.setting = setting;
    this.stepped = undefined;
    this.run = [];
    this.shade.reset();
    this.steps = [];
    this.refining = false;
    this.forced = true;
    this.loop?.requestFrame?.();
  }

  setStepDown(on: boolean) {
    if (on === this.stepDown) return;
    this.stepDown = on;
    if (on) return;
    this.stepped = undefined;
    this.steps = [];
    this.shade.reset();
    this.loop?.requestFrame?.();
  }

  setBeautifulReady(ready: boolean) {
    if (ready === this.ready) return;
    this.ready = ready;
    this.refining = false;
    this.forced = true;
    this.loop?.requestFrame?.();
  }

  get effective(): Quality {
    return this.stepped ?? this.setting;
  }

  tier(): Tier {
    if (!this.ready) return 'fast';
    const effective = this.effective;
    if (effective === 'beautiful') return 'beautiful';
    return effective === 'auto' && this.refining ? 'beautiful' : 'fast';
  }

  get shadesMoving(): boolean {
    const stepped = this.setting === 'beautiful' && this.stepped === 'auto';
    return this.ready && stepped && !this.steps.includes('movingOcclusion');
  }

  movingShaded(shaded: boolean) {
    this.shadedMoving = shaded;
  }

  get shownTier(): Tier {
    return this.shown;
  }

  get state(): FrameState {
    return this.frameState;
  }

  get moving(): boolean {
    return this.sources.size > 0;
  }

  get interactive(): boolean {
    return [...this.sources].some((source) => INTERACTIVE.has(source));
  }

  get held(): string {
    if (this.frameState === 'settled') return '';
    const held = [...this.sources].sort();
    if (this.owed) held.push('owed');
    if (this.refining) held.push('refine');
    if (this.waiting) held.push(this.waiting);
    if (!held.length) held.push('settling');
    if (this.cuts) held.push(`cut=${this.cuts}`);
    return held.join(' ');
  }

  private heldBy: ((held: string) => void) | undefined;

  watchHeld(tell: ((held: string) => void) | undefined) {
    this.heldBy = tell;
    tell?.(this.held);
  }

  private tell() {
    this.heldBy?.(this.held);
  }

  setMoving(source: string, moving: boolean) {
    const was = this.moving;
    if (moving) this.sources.add(source);
    else this.sources.delete(source);
    if (moving) {
      this.refining = false;
      this.waiting = undefined;
      this.draws.start();
      this.unsettle();
    } else this.armSettle();
    if (was && !this.moving) this.loop?.onStill?.();
    this.tell();
  }

  compileStarted() {
    this.compileRuns += 1;
  }

  frameHeld() {
    this.heldFrames += 1;
    this.ambient = false;
  }

  ambientFrame() {
    this.ambient = true;
  }

  frameStarted(): Tier {
    this.shadedMoving = false;
    const ambient = this.ambient && !this.moving && !this.refining && !this.owed && !this.forced;
    this.ambient = false;
    if (ambient) {
      this.drawing = { tier: this.shown, at: this.clock.now(), refined: false, ambient: true };
      return this.shown;
    }
    this.owed = false;
    this.forced = false;
    this.draws.start();
    this.unsettle();
    const tier = this.tier();
    this.drawing = { tier, at: this.clock.now(), refined: this.refining && tier === 'beautiful' };
    return tier;
  }

  frameDrawn(report: FrameReport) {
    const now = this.clock.now();
    const drawing = this.drawing ?? { tier: this.tier(), at: now, refined: false };
    this.drawing = undefined;
    if (drawing.ambient) {
      this.frames += 1;
      this.last = report;
      this.lastCounted = false;
      queueMicrotask(() => this.loop?.onChange(this.frameState, this.shown));
      return;
    }
    const counted = this.lastFrameAt !== undefined && this.lastCounted && !report.compiled;
    if (counted) {
      const time = now - this.lastFrameAt!;
      this.times.push(time);
      if (this.times.length > SAMPLES) this.times.shift();
      if (drawing.tier === 'beautiful' && !drawing.refined) this.run.push(time);
      else if (this.shadedMoving && this.shade.slow(time)) this.stepTo('movingOcclusion');
    }
    this.lastFrameAt = now;
    this.lastCounted = true;
    this.frames += 1;
    this.recent = this.recent.filter((f) => now - f.at < RECENT_MS);
    this.recent.push({ at: now, drawCalls: report.drawCalls });
    this.last = report;
    if (drawing.tier !== this.shown) {
      this.shown = drawing.tier;
      this.loop?.onChange(this.frameState, this.shown);
    }

    if (drawing.refined) {
      this.refining = false;
      this.refinedCount += 1;
      return this.whenDrawn(
        () => {
          this.refinedMs = this.clock.now() - drawing.at;
          const slow = !report.compiled && this.refinedMs > SLOW_REFINE_MS;
          if (slow && this.stepDown && this.loop?.requestFrame) {
            this.stepTo('fast');
            this.owed = true;
            this.loop.requestFrame();
            return this.armSettle();
          }
          this.settle();
        },
        () => this.armSettle(),
      );
    } else if (this.run.length >= STEP_DOWN_FRAMES) {
      const sorted = this.run.slice(-STEP_DOWN_FRAMES).sort((a, b) => a - b);
      if (percentile(sorted, 0.5)! > SLOW_FRAME_MS) this.stepTo('auto');
      else this.run = this.run.slice(-STEP_DOWN_FRAMES + 1);
    }
    this.armSettle();
  }

  private whenDrawn(then: () => void, otherwise?: () => void) {
    const draw = this.draws.current;
    this.waiting = 'gpu';
    this.tell();
    const done = () => {
      if (this.waiting === 'gpu') this.waiting = undefined;
      if (draw.ended) {
        this.cuts += 1;
        return this.tell();
      }
      if (!this.moving) then();
      else otherwise?.();
    };
    if (this.loop?.whenDrawn) this.loop.whenDrawn(done);
    else done();
  }

  private stepTo(step: StepDown) {
    this.run = [];
    if (!this.stepDown) return;
    if (step !== 'movingOcclusion') this.stepped = step;
    this.steps.push(step);
    this.loop?.onStepDown?.(step);
  }

  private unsettle() {
    this.settling.end();
    if (this.frameState === 'moving') return;
    this.frameState = 'moving';
    this.loop?.onChange('moving', this.shown);
    this.tell();
  }

  private settle() {
    this.settling.end();
    this.frameState = 'settled';
    this.waiting = undefined;
    this.cuts = 0;
    this.lastCounted = false;
    this.run = [];
    this.loop?.onChange('settled', this.shown);
    this.tell();
  }

  private armSettle() {
    this.settling.start().after(SETTLE_MS, () => {
      if (this.moving) return;
      const pending = this.loop?.framePending() ?? false;
      this.waiting = pending ? 'frame' : undefined;
      if (this.owed || pending) {
        this.tell();
        return this.armSettle();
      }
      this.lastCounted = false;
      this.run = [];
      const refine = this.ready && this.effective === 'auto' && this.shown === 'fast';
      if (refine && this.loop?.requestFrame) {
        this.refining = true;
        this.loop.beforeRefine?.();
        this.loop.beforeSettle?.();
        this.loop.requestFrame();
        return this.tell();
      }
      if (this.loop?.requestFrame && this.loop.beforeSettle?.()) {
        this.owed = true;
        this.loop.requestFrame();
        this.tell();
        return this.armSettle();
      }
      this.whenDrawn(() => this.settle());
    });
  }

  perf(): PerfData {
    const sorted = [...this.times].sort((a, b) => a - b);
    const now = this.clock.now();
    const recent = this.recent.filter((f) => now - f.at < RECENT_MS);
    return {
      ...this.last,
      setting: this.setting,
      tier: this.shown,
      state: this.frameState,
      frames: this.frames,
      compileRuns: this.compileRuns,
      heldFrames: this.heldFrames,
      recentDrawCalls: recent.reduce((sum, f) => sum + f.drawCalls, 0),
      recentFrames: recent.length,
      medianFrameMs: percentile(sorted, 0.5),
      p95FrameMs: percentile(sorted, 0.95),
      refinedFrameMs: this.refinedMs,
      refinedFrames: this.refinedCount,
      beautifulReady: this.ready,
      steppedDown: this.stepped,
      stepsDown: [...this.steps],
      ...stillReport(),
      viewerRenders: viewerRenders(),
      sceneSteps: sceneSteps(),
    };
  }

  dispose() {
    this.settling.end();
    this.loop = undefined;
  }
}
