import { PerspectiveCamera, Scene, type Object3D, type Vector2, type WebGLExtensions } from 'three';
import { vi } from 'vitest';
import type { AmbientOcclusion } from '../beautiful/render-beautiful';
import { roomCaptured } from '../lighting/captures';
import { FrameGovernor, type FrameState, type Tier } from '../quality/governor';
import type { Quality } from '../quality/setting';
import type { FrameFenceContext } from '../scene/frameFence';
import { frameTurn } from '../scene/frameTurn';
import { FrameOutput, gpuIdle, type Antialiasing, type GpuFence } from '../scene/output';
import { createScope } from '../scope/scope';
import { report } from './governorRig';

export const RAF_MS = 16;
export const DRAG_STEPS = 60;
export const LAST_STEP_SHOWN_MS = 12_000;

const WIDTH = 64;
const HEIGHT = 32;
const SIGNALED = 0x9119;
const UNSIGNALED = 0x9118;
const ALREADY_SIGNALED = 0x911a;
const TIMEOUT_EXPIRED = 0x911b;
const AGENT_FRAME_MS = 100;
const WALK_STEP = 0.02;
const MOST_FRAMES_ASKED = 60;

export interface GpuCosts {
  fast: number;
  beautiful: number;
  captures: number;
  jitter?: number;
}

export type Gate = 'app' | 'anySlot' | 'oneSlot';

export interface ModelOptions {
  costs: GpuCosts;
  quality: Quality;
  antialiasing?: Antialiasing;
  seed?: number;
  adapts?: boolean;
  capturesAfterWalk?: boolean;
  gate?: Gate;
}

const GATES: Record<Gate, (background: boolean) => boolean> = {
  app: (background) => background,
  anySlot: () => false,
  oneSlot: () => true,
};

export interface Drawn {
  at: number;
  done: number;
  tier: Tier;
  export: boolean;
  moving: boolean;
  interactive: boolean;
  sources: readonly string[];
  onGpu: number;
  captured: boolean;
}

export interface Mark {
  at: number;
  state: FrameState;
  tier: Tier;
}

export interface Settle {
  at: number;
  queued: number;
}

export interface Move {
  source: string;
  start: number;
  end: number;
  samples: string[];
  drawn: Drawn[];
}

export interface DragRun extends Move {
  frames: number;
  shown: number | undefined;
}

const now = () => performance.now();
const untilVsync = () => (Math.floor(now() / RAF_MS) + 1) * RAF_MS - now();

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inOrderGpu() {
  let busyUntil = 0;
  const syncs = new Map<WebGLSync, { placed: number; done: number }>();
  const signalled = (sync: WebGLSync) => {
    const known = syncs.get(sync);
    return known !== undefined && known.placed < now() && known.done <= now();
  };
  const gl: FrameFenceContext & GpuFence = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    SIGNALED,
    TIMEOUT_EXPIRED,
    fenceSync: () => {
      const sync: WebGLSync = {};
      syncs.set(sync, { placed: now(), done: Math.max(busyUntil, now()) });
      return sync;
    },
    flush: () => undefined,
    getSyncParameter: (sync) => (signalled(sync) ? SIGNALED : UNSIGNALED),
    clientWaitSync: (sync) => (signalled(sync) ? ALREADY_SIGNALED : TIMEOUT_EXPIRED),
    deleteSync: (sync) => void (sync && syncs.delete(sync)),
    isContextLost: () => false,
  };
  return {
    gl,
    submit: (ms: number) => void (busyUntil = Math.max(busyUntil, now()) + ms),
    done: () => Math.max(busyUntil, now()),
    queued: () => Math.max(0, busyUntil - now()),
  };
}

type Renderer = ConstructorParameters<typeof FrameOutput>[0];
type Bound = Parameters<Renderer['setRenderTarget']>[0];

function chargingRenderer(
  gl: FrameFenceContext & GpuFence,
  scene: Scene,
  charge: (share: number) => void,
) {
  let into: Bound = null;
  const extensions: Partial<WebGLExtensions> = { has: () => true };
  const fake: Partial<Renderer> = {
    autoClear: true,
    extensions: extensions as WebGLExtensions,
    getContext: () => gl as WebGL2RenderingContext,
    getDrawingBufferSize: (size: Vector2) => size.set(WIDTH, HEIGHT),
    setClearColor: () => undefined,
    clear: () => undefined,
    setRenderTarget: (target) => void (into = target),
    render: (object: Object3D) => {
      if (object !== scene) return;
      charge(into ? (into.width * into.height) / (WIDTH * HEIGHT) : 1);
    },
  };
  return fake as Renderer;
}

const occlusion: AmbientOcclusion = {
  shades: true,
  shadesMoving: false,
  render: () => undefined,
  dispose: () => undefined,
};

export type FrameModel = ReturnType<typeof startModel>;

function startModel(options: ModelOptions) {
  const { costs, quality, seed = 1 } = options;
  const rand = seeded(seed);
  const jittered = (ms: number) => ms * (1 + (costs.jitter ?? 0) * (2 * rand() - 1));
  const timers = createScope();
  const gpu = inOrderGpu();
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 100);
  camera.updateMatrixWorld();
  let drawing: Tier = 'fast';
  const renderer = chargingRenderer(gpu.gl, scene, (share) =>
    gpu.submit(jittered(costs[drawing]) * share),
  );
  const output = new FrameOutput(renderer, { adapts: options.adapts ?? true, now });
  output.setAmbientOcclusion(occlusion);
  output.setAntialiasing(options.antialiasing ?? 'best');
  const governor = new FrameGovernor(undefined, { stepDown: false });

  const loop = { frames: 0, running: false, inFrame: false };
  let cancelVsync: () => void = () => undefined;
  const subscribers = new Set<() => void>();
  const drawn: Drawn[] = [];
  const marks: Mark[] = [];
  const settles: Settle[] = [];
  let state: FrameState = governor.state;
  let shown: Tier = governor.shownTier;
  let sunFollowsMove = false;
  let capturesStale = false;
  const sources = new Set<string>();

  const invalidate = (frames = 1) => {
    if (frames > 1) loop.frames = Math.min(MOST_FRAMES_ASKED, loop.frames + frames);
    else loop.frames = loop.inFrame ? 2 : 1;
    if (loop.running) return;
    loop.running = true;
    cancelVsync = timers.after(untilVsync(), vsyncFrame);
  };
  const setMoving = (source: string, on: boolean) => {
    if (on) sources.add(source);
    else sources.delete(source);
    governor.setMoving(source, on);
  };
  const onGpu = () => drawn.filter((frame) => frame.done > now()).length;

  const draw = (tier: Tier, still: boolean) => {
    const at = now();
    const before = onGpu();
    const moving = governor.moving;
    const captured = !moving && capturesStale;
    if (captured) {
      capturesStale = false;
      roomCaptured();
      gpu.submit(jittered(costs.captures));
    }
    drawing = tier;
    output.render(scene, camera, tier, { moving: governor, still, invalidate: () => invalidate() });
    drawn.push({
      at,
      done: gpu.done(),
      tier,
      export: still,
      moving,
      interactive: governor.interactive,
      sources: [...sources],
      onGpu: before,
      captured,
    });
    sunFollowsMove = moving;
    return report();
  };
  const gate = GATES[options.gate ?? 'app'];
  const turn = () =>
    frameTurn(governor, {
      compiling: () => false,
      gpuBehind: (background) => output.gpuBehind(gate(background)),
      again: () => invalidate(),
      onGpu: () => output.fence.onGpu(),
      draw: (tier) => draw(tier, false),
    });
  function vsyncFrame() {
    cancelVsync = timers.after(untilVsync(), vsyncFrame);
    loop.running = true;
    loop.inFrame = true;
    const asked = loop.frames > 0;
    if (asked) {
      for (const run of [...subscribers]) run();
      turn();
      loop.frames = Math.max(0, loop.frames - 1);
    }
    loop.inFrame = false;
    if (asked && loop.frames > 0) return;
    loop.running = false;
    cancelVsync();
  }

  governor.attach({
    onChange: (next, tier) => {
      if (next === 'settled' && state !== 'settled')
        settles.push({ at: now(), queued: gpu.queued() });
      state = next;
      shown = tier;
      marks.push({ at: now(), state: next, tier });
    },
    framePending: () => loop.frames > 0,
    requestFrame: () => invalidate(),
    beforeSettle: () => sunFollowsMove || output.owesSettle(),
    whenDrawn: (done) => {
      const idle = async () => {
        await gpuIdle(gpu.gl);
        done();
      };
      void idle();
    },
  });
  governor.setSetting(quality);
  governor.setBeautifulReady(true);

  const pass = (ms: number) => vi.advanceTimersByTimeAsync(Math.max(0, ms));
  const vsync = () => pass(untilVsync());
  const mark = () => `${state}/${shown}`;

  const everyFrame = (run: () => void) => {
    subscribers.add(run);
    return () => void subscribers.delete(run);
  };

  async function held(source: string, ms: number, moves: () => void): Promise<Move> {
    const start = now();
    const samples: string[] = [];
    let holding = true;
    const off = everyFrame(() => {
      if (!holding) return;
      if (!sources.has(source)) setMoving(source, true);
      moves();
      invalidate();
    });
    invalidate();
    while (now() - start < ms) {
      await vsync();
      samples.push(mark());
    }
    holding = false;
    const end = now();
    await vsync();
    off();
    setMoving(source, false);
    return {
      source,
      start,
      end,
      samples,
      drawn: drawn.filter((f) => f.at >= start && f.at <= end),
    };
  }

  async function drag(steps = DRAG_STEPS, shownMs = LAST_STEP_SHOWN_MS): Promise<DragRun> {
    const frames = () => governor.perf().frames;
    const start = now();
    setMoving('drag', true);
    await vsync();
    await vsync();
    const before = frames();
    await vsync();
    let afterLast = frames();
    for (let step = 0; step < steps; step++) {
      if (loop.frames === 0) invalidate();
      afterLast = frames();
      await vsync();
    }
    await vsync();
    const counted = frames() - before;
    const waited = now();
    while (frames() <= afterLast && now() - waited < shownMs) await vsync();
    const shown = frames() > afterLast ? now() - waited : undefined;
    const end = now();
    setMoving('drag', false);
    await vsync();
    await vsync();
    for (let step = 0; step < steps; step++) await vsync();
    const moved = drawn.filter((f) => f.at >= start && f.at <= end);
    return { source: 'drag', start, end, samples: [], drawn: moved, frames: counted, shown };
  }

  return {
    governor,
    output,
    drawn,
    marks,
    settles,
    mark,
    queued: gpu.queued,
    onGpu,
    pass,
    after: timers.after,
    drag,

    async load(ms: number) {
      const end = now() + ms;
      setMoving('textures', true);
      invalidate();
      const handOver = () => {
        if (now() >= end) return;
        invalidate();
        timers.after(60 + rand() * 240, handOver);
      };
      handOver();
      await pass(end - now());
      capturesStale = true;
      setMoving('textures', false);
      invalidate();
    },

    async until(done: () => boolean, maxMs: number): Promise<boolean> {
      const end = now() + maxMs;
      while (!done()) {
        if (now() >= end) return false;
        await vsync();
      }
      return true;
    },

    async walk(ms: number): Promise<Move> {
      const walked = await held('walk', ms, () => {
        camera.position.x += WALK_STEP;
        camera.updateMatrixWorld();
      });
      if (options.capturesAfterWalk ?? true) capturesStale = true;
      return walked;
    },

    pet(ms: number) {
      setMoving('actors', true);
      invalidate();
      const off = everyFrame(() => invalidate());
      timers.after(ms, () => {
        off();
        setMoving('actors', false);
      });
    },

    agents() {
      let pending = false;
      everyFrame(() => {
        if (pending) return;
        pending = true;
        timers.after(AGENT_FRAME_MS, () => {
          pending = false;
          governor.ambientFrame();
          invalidate();
        });
      });
      invalidate();
    },

    async drawNow(tier: Tier = 'beautiful') {
      await output.fence.idle();
      draw(tier, true);
    },

    end() {
      timers.end();
      governor.dispose();
      output.dispose();
    },
  };
}

export async function withFrameModel<T>(
  options: ModelOptions,
  script: (model: FrameModel) => Promise<T>,
): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], now: 0 });
  const model = startModel(options);
  try {
    return await script(model);
  } finally {
    model.end();
    vi.clearAllTimers();
    vi.useRealTimers();
  }
}
