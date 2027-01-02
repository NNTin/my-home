import { describe, expect, it } from 'vitest';
import type { Tier } from '../quality/governor';
import {
  RAF_MS,
  withFrameModel,
  type Drawn,
  type FrameModel,
  type GpuCosts,
  type ModelOptions,
  type Move,
} from '../test/frameModel';
import { FRAMES_IN_FLIGHT } from './frameFence';
import { GPU_WAIT_MS } from './gpuIdle';

const PHONE_GPU: GpuCosts = { fast: 60, beautiful: 120, captures: 180, jitter: 0.2 };
const SLOW_GPU: GpuCosts = { fast: 300, beautiful: 600, captures: 900, jitter: 0.2 };
const SWIFTSHADER: GpuCosts = { fast: 900, beautiful: 1800, captures: 2700, jitter: 0.2 };
const GPUS: readonly [string, GpuCosts][] = [
  ['a desktop GPU', { fast: 16, beautiful: 32, captures: 48, jitter: 0.2 }],
  ['a phone', PHONE_GPU],
  ['a slow GPU', SLOW_GPU],
  ['SwiftShader', SWIFTSHADER],
  ['a slower SwiftShader', { fast: 1500, beautiful: 3000, captures: 4500, jitter: 0.2 }],
  ['the slowest SwiftShader', { fast: 3000, beautiful: 6000, captures: 0, jitter: 0.2 }],
];
const SEEDS = [1, 2, 3, 4, 5];
const WALK_MS = 650;
const PHONE: Omit<ModelOptions, 'costs'> = { quality: 'auto' };
const DESKTOP: Omit<ModelOptions, 'costs'> = { quality: 'beautiful' };

const loadMs = (seed: number) => 3000 + ((seed * 677) % 1500);
const settleWithin = ({ fast }: GpuCosts) => 20_000 + 30 * fast;

async function settled(model: FrameModel, costs: GpuCosts, tier: Tier | 'any' = 'beautiful') {
  const wanted = tier === 'any' ? 'settled/' : `settled/${tier}`;
  const reached = await model.until(() => model.mark().startsWith(wanted), settleWithin(costs));
  expect(reached, `${wanted} in time, at ${model.mark()}`).toBe(true);
}

const firstFrameMs = (move: Move) => (move.drawn[0]?.at ?? Infinity) - move.start;

const walkTiersPass = (samples: readonly string[]) => {
  const first = samples.indexOf('moving/fast');
  return first >= 0 && samples.slice(first).every((mark) => mark === 'moving/fast');
};

function slotsKept(drawn: readonly Drawn[]) {
  for (const frame of drawn) {
    const slots = frame.interactive && !frame.export ? FRAMES_IN_FLIGHT : 1;
    expect(frame.onGpu, `frames on the GPU when one was drawn at ${frame.at} ms`).toBeLessThan(
      slots,
    );
  }
}

describe.each(GPUS)('the frame loop on %s', (_, costs) => {
  it('keeps at most two frames on the GPU, and starts a frame at rest only on an idle GPU', async () => {
    for (const seed of SEEDS.slice(0, 3)) {
      await withFrameModel({ ...PHONE, costs, seed }, async (model) => {
        await model.load(loadMs(seed));
        model.agents();
        await settled(model, costs, 'any');
        model.pet(2000);
        await model.walk(WALK_MS);
        void model.drawNow('fast');
        await model.walk(WALK_MS);
        await model.pass(10 * costs.beautiful);
        slotsKept(model.drawn);
        expect(model.drawn.filter((frame) => frame.export)).toHaveLength(1);
      });
    }
  });

  it('draws the walk check’s first frame at once after the view settled', async () => {
    for (const seed of SEEDS) {
      await withFrameModel({ ...PHONE, costs, seed }, async (model) => {
        await model.load(loadMs(seed));
        await settled(model, costs);
        await model.pass(80 + ((seed * 37) % 140));
        const walk = await model.walk(WALK_MS);
        expect(walkTiersPass(walk.samples), walk.samples.join(' ')).toBe(true);
        expect(firstFrameMs(walk)).toBeLessThanOrEqual(RAF_MS);
      });
    }
  });

  it('draws the last step of every drag of the perf check', async () => {
    for (const seed of SEEDS.slice(0, 3)) {
      await withFrameModel({ ...DESKTOP, costs, seed }, async (model) => {
        await model.load(loadMs(seed));
        await settled(model, costs);
        for (let run = 0; run <= 5; run++) {
          const drag = await model.drag();
          expect(drag.shown, `drag ${run} drew its last step`).toBeDefined();
        }
      });
    }
  });

  it('draws the first frame of a move at the next rAF when a slot is free', async () => {
    for (const seed of SEEDS.slice(0, 3)) {
      await withFrameModel({ ...PHONE, costs, seed }, async (model) => {
        await model.load(loadMs(seed));
        for (const wait of [0, costs.fast / 2, costs.fast, 3 * costs.fast]) {
          await model.pass(wait);
          const busy = model.onGpu();
          const walk = await model.walk(WALK_MS);
          if (busy >= FRAMES_IN_FLIGHT) continue;
          expect(firstFrameMs(walk), `with ${busy} on the GPU`).toBeLessThanOrEqual(RAF_MS);
        }
      });
    }
  });

  it('settles a view that stops moving, at the beautiful tier on a phone and a desktop', async () => {
    for (const options of [PHONE, DESKTOP])
      await withFrameModel({ ...options, costs, seed: 7 }, async (model) => {
        await model.load(loadMs(7));
        await settled(model, costs);
        await model.walk(WALK_MS);
        await settled(model, costs);
        expect(model.governor.moving).toBe(false);
      });
  });
});

describe('the frame loop at rest', () => {
  it('marks a view settled only once the GPU has drawn it', async () => {
    await withFrameModel({ ...PHONE, costs: SWIFTSHADER, seed: 1 }, async (model) => {
      await model.load(loadMs(1));
      await settled(model, SWIFTSHADER);
      await model.walk(WALK_MS);
      await settled(model, SWIFTSHADER);
      for (const settle of model.settles) expect(settle.queued, `at ${settle.at} ms`).toBe(0);
    });
  });

  it('refines a phone’s view while live agents loop, and keeps it beautiful', async () => {
    await withFrameModel({ ...PHONE, costs: PHONE_GPU, seed: 1 }, async (model) => {
      await model.load(loadMs(1));
      model.agents();
      await settled(model, PHONE_GPU);
      const from = performance.now();
      await model.pass(10_000);
      const looped = model.drawn.filter((f) => f.at > from);
      for (let at = from; at < from + 10_000; at += 2000)
        expect(looped.some((f) => f.at >= at && f.at < at + 2000)).toBe(true);
      expect(new Set(looped.map((f) => f.tier))).toEqual(new Set(['beautiful']));
      const marks = model.marks.filter((m) => m.at > from).map((m) => `${m.state}/${m.tier}`);
      expect(new Set(marks)).toEqual(new Set(['settled/beautiful']));
    });
  });
});

describe('the frame loop beside work that serves no input', () => {
  it('keeps a slot free for a walk while a pet walks', async () => {
    await withFrameModel({ ...PHONE, costs: SLOW_GPU, seed: 1 }, async (model) => {
      await model.load(loadMs(1));
      await settled(model, SLOW_GPU);
      model.pet(20_000);
      for (const wait of [2000, 1000, 1000]) {
        await model.pass(wait);
        const walk = await model.walk(WALK_MS);
        expect(firstFrameMs(walk)).toBeLessThanOrEqual(RAF_MS);
      }
    });
  });

  it('draws an export only on an idle GPU, like a frame at rest', async () => {
    await withFrameModel({ ...PHONE, costs: SLOW_GPU, seed: 1 }, async (model) => {
      await model.load(loadMs(1));
      await settled(model, SLOW_GPU);
      model.after(500, () => void model.drawNow());
      await model.walk(2000);
      await model.until(() => model.drawn.some((frame) => frame.export), GPU_WAIT_MS);
      const exported = model.drawn.find((frame) => frame.export);
      expect(exported?.onGpu).toBe(0);
    });
  });

  it('draws an export during a walk once the walk’s frames on the GPU are drawn', async () => {
    await withFrameModel({ ...PHONE, costs: SLOW_GPU, seed: 1 }, async (model) => {
      await model.load(loadMs(1));
      await settled(model, SLOW_GPU);
      const asked: number[] = [];
      for (const at of [500, 1130, 1770])
        model.after(at, () => {
          asked.push(performance.now());
          void model.drawNow('fast');
        });
      await model.walk(2500);
      await model.until(() => model.drawn.filter((f) => f.export).length === 3, GPU_WAIT_MS);
      const exports = model.drawn.filter((frame) => frame.export);
      expect(exports).toHaveLength(3);
      exports.forEach((frame, i) => {
        expect(frame.onGpu).toBe(0);
        expect(frame.at - (asked[i] ?? 0)).toBeLessThanOrEqual(
          FRAMES_IN_FLIGHT * 1.25 * SLOW_GPU.fast,
        );
      });
    });
  });

  it('draws an export within a frame while a pet walks', async () => {
    await withFrameModel({ ...PHONE, costs: SLOW_GPU, seed: 1 }, async (model) => {
      await model.load(loadMs(1));
      await settled(model, SLOW_GPU);
      model.pet(20_000);
      for (const wait of [1000, 1130, 1270, 1410, 1550]) {
        await model.pass(wait);
        const asked = performance.now();
        const exported = () => model.drawn.find((frame) => frame.export && frame.at >= asked);
        void model.drawNow('fast');
        await model.until(() => exported() !== undefined, GPU_WAIT_MS);
        expect(exported()?.onGpu).toBe(0);
        expect((exported()?.at ?? Infinity) - asked).toBeLessThanOrEqual(1.5 * SLOW_GPU.fast);
      }
    });
  });
});
