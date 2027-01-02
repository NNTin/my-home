import { describe, expect, it } from 'vitest';
import { FrameGovernor, RECENT_MS, SETTLE_MS } from './governor';
import type { Quality } from './setting';
import { fakeClock, report, setup } from '../test/governorRig';

describe('the frame governor', () => {
  it('tells the frame loop when the last source stopped moving the view', () => {
    const { governor } = setup();
    let still = 0;
    governor.attach({
      onChange: () => undefined,
      framePending: () => false,
      onStill: () => still++,
    });
    governor.setMoving('orbit', true);
    governor.setMoving('drag', true);
    governor.setMoving('orbit', false);
    expect(still).toBe(0);
    governor.setMoving('drag', false);
    expect(still).toBe(1);
    governor.setMoving('drag', false);
    expect(still).toBe(1);
  });

  it('tells the sources a person moves from those that move the view on their own', () => {
    const { governor } = setup();
    for (const source of ['actors', 'models', 'piece-models', 'live', 'lapse', 'textures'])
      governor.setMoving(source, true);
    expect(governor.moving).toBe(true);
    expect(governor.interactive).toBe(false);
    for (const source of ['walk', 'orbit', 'drag', 'measure', 'cut', 'view', 'curtains']) {
      governor.setMoving(source, true);
      expect(governor.interactive, source).toBe(true);
      governor.setMoving(source, false);
    }
    expect(governor.interactive).toBe(false);
  });

  it.each(['fast', 'auto', 'beautiful'] as const)(
    'asks for no frame while the view rests, in the setting `%s`',
    (setting) => {
      const { governor, advance, frame, loop, drawRequested } = setup({ setting, ready: true });
      governor.setMoving('orbit', true);
      for (let i = 0; i < 5; i++) frame(16);
      governor.setMoving('orbit', false);
      advance(SETTLE_MS);
      drawRequested();
      advance(SETTLE_MS);
      expect(governor.state).toBe('settled');
      advance(60_000);
      expect(loop.requests).toBe(0);
      expect(governor.state).toBe('settled');
    },
  );

  it('settles 200 ms after the last frame, and not before', () => {
    const { governor, advance, seen, frame } = setup();
    expect(governor.state).toBe('moving');
    frame(0);
    advance(SETTLE_MS - 1);
    expect(governor.state).toBe('moving');
    advance(1);
    expect(governor.state).toBe('settled');
    expect(seen).toEqual(['settled/fast']);
  });

  it('a frame within the 200 ms puts the settle off; the next frame after it unsettles', () => {
    const { governor, advance, seen, frame } = setup();
    frame(0);
    frame(150);
    advance(150);
    expect(governor.state).toBe('moving');
    advance(50);
    expect(governor.state).toBe('settled');
    frame(1000);
    expect(governor.state).toBe('moving');
    advance(SETTLE_MS);
    expect(seen).toEqual(['settled/fast', 'moving/fast', 'settled/fast']);
  });

  it('does not settle while something moves the view, or while a frame is on its way', () => {
    const { governor, advance, frame, loop } = setup();
    governor.setMoving('orbit', true);
    frame(0);
    advance(1000);
    expect(governor.state).toBe('moving');
    expect(governor.moving).toBe(true);
    governor.setMoving('orbit', false);
    loop.pending = true;
    advance(SETTLE_MS);
    expect(governor.state).toBe('moving');
    loop.pending = false;
    advance(SETTLE_MS);
    expect(governor.state).toBe('settled');
  });

  it('several sources move the view independently', () => {
    const { governor, advance } = setup();
    governor.setMoving('orbit', true);
    governor.setMoving('drag', true);
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    expect(governor.state).toBe('moving');
    governor.setMoving('drag', false);
    advance(SETTLE_MS);
    expect(governor.state).toBe('settled');
    governor.setMoving('walk', true);
    expect(governor.state).toBe('moving');
  });

  it('draws the fast tier in every setting until the beautiful chunk is ready', () => {
    const { governor, loop } = setup();
    for (const setting of ['fast', 'auto', 'beautiful'] as const) {
      governor.setSetting(setting);
      expect(governor.tier()).toBe('fast');
      expect(governor.perf()).toMatchObject({ setting, beautifulReady: false });
    }
    expect(loop.requests).toBe(2);
  });

  it('measures the time from one moving frame to the next', () => {
    const { governor, frame } = setup();
    frame(0);
    for (const ms of [10, 20, 30, 40]) frame(ms);
    const perf = governor.perf();
    expect(perf.frames).toBe(5);
    expect(perf.medianFrameMs).toBe(30);
    expect(perf.p95FrameMs).toBe(40);
    expect(perf.drawCalls).toBe(140);
  });

  it('the pause while the view rests is not a frame time', () => {
    const { governor, frame } = setup();
    frame(0);
    frame(16);
    frame(5000);
    frame(16);
    expect(governor.perf().medianFrameMs).toBe(16);
    expect(governor.perf().p95FrameMs).toBe(16);
  });

  it('ignores a frame that compiled a shader when it judges frame times', () => {
    const { governor, frame } = setup();
    frame(0);
    frame(16);
    frame(900, { compiled: true, compiles: 7, programs: 7 });
    frame(16, { compiles: 7, programs: 7 });
    const perf = governor.perf();
    expect(perf.p95FrameMs).toBe(16);
    expect(perf.compiles).toBe(7);
  });

  it('counts the draw calls of the last 3 seconds, whatever the state', () => {
    const { governor, advance, frame } = setup();
    frame(0);
    frame(16);
    expect(governor.perf()).toMatchObject({ recentDrawCalls: 280, recentFrames: 2 });
    advance(SETTLE_MS);
    expect(governor.perf()).toMatchObject({ state: 'settled', recentDrawCalls: 280 });
    advance(RECENT_MS);
    expect(governor.perf()).toMatchObject({ recentDrawCalls: 0, recentFrames: 0 });
  });

  it('a frame drawn while the view should rest shows in the number', () => {
    const { governor, advance, frame } = setup();
    frame(0);
    advance(SETTLE_MS + RECENT_MS);
    expect(governor.perf()).toMatchObject({ state: 'settled', recentDrawCalls: 0 });
    for (let i = 0; i < 5; i++) frame(1000);
    advance(SETTLE_MS);
    expect(governor.perf()).toMatchObject({
      state: 'settled',
      recentDrawCalls: 3 * 140,
      recentFrames: 3,
    });
  });

  it('has no frame times before two frames were drawn, and no refined frame yet', () => {
    const { governor, frame } = setup();
    expect(governor.perf().medianFrameMs).toBeUndefined();
    frame(0);
    expect(governor.perf().p95FrameMs).toBeUndefined();
    expect(governor.perf().refinedFrameMs).toBeUndefined();
  });
});

describe('ambient frames, a figure that loops at its own low rate', () => {
  const ambient = (governor: FrameGovernor, frame: (ms: number) => void, ms: number) => {
    governor.ambientFrame();
    frame(ms);
  };

  it('keeps a settled view settled, at the tier on screen', async () => {
    const { governor, advance, seen, frame, tiers } = setup({ setting: 'beautiful', ready: true });
    frame(0);
    advance(SETTLE_MS);
    expect(governor.state).toBe('settled');
    const told = [...seen];
    for (let i = 0; i < 50; i++) ambient(governor, frame, 100);
    await Promise.resolve();
    expect(governor.state).toBe('settled');
    expect(new Set(seen.slice(told.length))).toEqual(new Set(['settled/beautiful']));
    expect(told.at(-1)).toBe('settled/beautiful');
    expect(tiers.slice(-1)).toEqual(['beautiful']);
  });

  it('keep a refined `auto` view beautiful while they come, and ask for no refine', async () => {
    const { governor, advance, seen, frame, loop, tiers, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    drawRequested();
    expect(seen.at(-1)).toBe('settled/beautiful');
    for (let i = 0; i < 30; i++) ambient(governor, frame, 100);
    expect(tiers.slice(-30)).toEqual(Array(30).fill('beautiful'));
    await Promise.resolve();
    expect(governor.state).toBe('settled');
    expect(new Set(seen.slice(-30))).toEqual(new Set(['settled/beautiful']));
    advance(SETTLE_MS);
    expect(loop.requests).toBe(0);
  });

  it('come at the fast tier in `auto` while a move’s frames are on screen, until the refine they do not put off', () => {
    const { governor, advance, frame, loop, tiers, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    drawRequested();
    governor.setMoving('orbit', true);
    frame(16);
    governor.setMoving('orbit', false);
    for (let i = 0; i < 3; i++) ambient(governor, frame, 50);
    expect(tiers.slice(-3)).toEqual(['fast', 'fast', 'fast']);
    expect(loop.requests).toBe(0);
    advance(SETTLE_MS - 150);
    expect(loop.requests).toBe(1);
    drawRequested();
    ambient(governor, frame, 100);
    expect(tiers.slice(-2)).toEqual(['beautiful', 'beautiful']);
    expect(governor.state).toBe('settled');
  });

  it('let `auto` settle and refine after an orbit, without putting off the settle under way', () => {
    const { governor, advance, frame, loop, tiers, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    drawRequested();
    governor.setMoving('orbit', true);
    for (let i = 0; i < 5; i++) frame(16);
    governor.setMoving('orbit', false);
    ambient(governor, frame, 100);
    expect(loop.requests).toBe(0);
    advance(SETTLE_MS - 100);
    expect(loop.requests).toBe(1);
    drawRequested();
    expect(tiers.at(-1)).toBe('beautiful');
    expect(governor.state).toBe('settled');
  });

  it('mark the view anew after the frame, so a settle told while one was still to come is told again', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    let pending = false;
    let view = 'moving';
    governor.attach({
      onChange: (state) => (view = state === 'settled' && pending ? 'moving' : state),
      framePending: () => false,
      whenDrawn: (done) => {
        pending = true;
        done();
      },
    });
    governor.frameStarted();
    governor.frameDrawn(report());
    advance(SETTLE_MS);
    expect(governor.state).toBe('settled');
    expect(view).toBe('moving');
    governor.ambientFrame();
    governor.frameStarted();
    governor.frameDrawn(report());
    pending = false;
    await Promise.resolve();
    expect(view).toBe('settled');
  });

  it('say what holds the view: its sources, a frame on its way, the GPU, or the settle under way', () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    const held: string[] = [];
    let pending = true;
    let drawn: (() => void) | undefined;
    governor.attach({
      onChange: () => undefined,
      framePending: () => pending,
      whenDrawn: (done) => (drawn = done),
    });
    governor.watchHeld((why) => held.push(why));
    governor.setMoving('orbit', true);
    governor.setMoving('textures', true);
    expect(held.at(-1)).toBe('orbit textures');
    governor.setMoving('orbit', false);
    governor.setMoving('textures', false);
    expect(held.at(-1)).toBe('settling');
    advance(SETTLE_MS);
    expect(held.at(-1)).toBe('frame');
    governor.setMoving('orbit', true);
    expect(held.at(-1)).toBe('orbit');
    governor.setMoving('orbit', false);
    pending = false;
    advance(SETTLE_MS);
    expect(held.at(-1)).toBe('gpu');
    drawn?.();
    expect(governor.state).toBe('settled');
    expect(held.at(-1)).toBe('');
  });

  it('a frame held for a compile drops the ambient mark, so the frame after it is a real one', () => {
    const { governor, advance, frame } = setup();
    frame(0);
    advance(SETTLE_MS);
    governor.ambientFrame();
    governor.frameHeld();
    frame(0);
    expect(governor.state).toBe('moving');
  });

  it('lets a view that rests settle though they come every 100 ms', () => {
    const { governor, advance, frame } = setup();
    frame(0);
    ambient(governor, frame, 100);
    expect(governor.state).toBe('moving');
    ambient(governor, frame, 100);
    advance(1);
    expect(governor.state).toBe('settled');
  });

  it('are frames like any other while something moves the view, and a frame after them unsettles', () => {
    const { governor, advance, frame } = setup();
    frame(0);
    advance(SETTLE_MS);
    governor.setMoving('orbit', true);
    ambient(governor, frame, 100);
    governor.setMoving('orbit', false);
    expect(governor.state).toBe('moving');
    advance(SETTLE_MS);
    expect(governor.state).toBe('settled');
    ambient(governor, frame, 100);
    frame(100);
    expect(governor.state).toBe('moving');
  });

  it('do not take the frame the beautiful chunk asks for when it is ready', () => {
    const { governor, advance, frame, tiers } = setup({ setting: 'beautiful' });
    frame(0);
    advance(SETTLE_MS);
    expect(tiers.at(-1)).toBe('fast');
    governor.ambientFrame();
    governor.setBeautifulReady(true);
    frame(0);
    expect(tiers.at(-1)).toBe('beautiful');
  });

  it('do not take the frame a new setting asks for', () => {
    const { governor, advance, frame, tiers } = setup({ ready: true });
    frame(0);
    advance(SETTLE_MS);
    governor.ambientFrame();
    governor.setSetting('beautiful');
    frame(0);
    expect(tiers.at(-1)).toBe('beautiful');
    governor.ambientFrame();
    frame(100);
    expect(tiers.at(-1)).toBe('beautiful');
  });

  it('do not take the place of the refined frame `auto` asked for', () => {
    const { governor, advance, frame, loop, tiers } = setup({ setting: 'auto', ready: true });
    frame(0);
    advance(SETTLE_MS);
    expect(loop.requests).toBe(1);
    ambient(governor, frame, 0);
    expect(tiers.slice(-1)).toEqual(['beautiful']);
    expect(governor.state).toBe('settled');
  });
});

describe('the tiers (docs/design/realistic-render.md §3.5)', () => {
  it('`fast` draws fast frames, moving and at rest', () => {
    const { governor, advance, frame, tiers, loop } = setup({ setting: 'fast', ready: true });
    frame(0);
    frame(16);
    advance(SETTLE_MS);
    expect(tiers).toEqual(['fast', 'fast']);
    expect(governor.state).toBe('settled');
    expect(loop.requests).toBe(0);
    expect(governor.shownTier).toBe('fast');
  });

  it('`beautiful` draws beautiful frames, moving and at rest', () => {
    const { governor, advance, frame, tiers, seen, loop } = setup({
      setting: 'beautiful',
      ready: true,
    });
    governor.setMoving('orbit', true);
    frame(0);
    frame(16);
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    expect(tiers).toEqual(['beautiful', 'beautiful']);
    expect(seen.at(-1)).toBe('settled/beautiful');
    expect(loop.requests).toBe(0);
  });

  it('`auto` draws fast frames while moving and exactly one beautiful frame after input ends', () => {
    const { governor, advance, frame, tiers, seen, loop, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    governor.setMoving('orbit', true);
    for (let i = 0; i < 5; i++) frame(16);
    governor.setMoving('orbit', false);
    expect(tiers).toEqual(Array(5).fill('fast'));
    advance(SETTLE_MS - 1);
    expect(loop.requests).toBe(0);
    advance(1);
    expect(loop.requests).toBe(1);
    expect(governor.state).toBe('moving');
    drawRequested(120);
    expect(tiers.slice(5)).toEqual(['beautiful']);
    expect(governor.state).toBe('settled');
    expect(seen.at(-1)).toBe('settled/beautiful');
    advance(10 * SETTLE_MS);
    expect(loop.requests).toBe(0);
    expect(governor.perf()).toMatchObject({
      refinedFrames: 1,
      refinedFrameMs: 120,
      tier: 'beautiful',
    });
  });

  it('ends what would move the view on, before it asks for the refined frame', () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    const order: string[] = [];
    governor.attach({
      onChange: () => undefined,
      framePending: () => false,
      requestFrame: () => order.push('frame'),
      beforeRefine: () => order.push('end damping'),
    });
    governor.setSetting('auto');
    governor.setBeautifulReady(true);
    order.length = 0;
    governor.frameStarted();
    governor.frameDrawn(report());
    advance(SETTLE_MS);
    expect(order).toEqual(['end damping', 'frame']);
  });

  it('draws the one frame the loop still owes the view before it settles, and asks once', () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    const order: string[] = [];
    let owed = true;
    governor.attach({
      onChange: (state) => order.push(state),
      framePending: () => false,
      requestFrame: () => order.push('frame'),
      beforeSettle: () => {
        order.push('asked');
        const was = owed;
        owed = false;
        return was;
      },
    });
    governor.setSetting('fast');
    order.length = 0;
    governor.frameStarted();
    governor.frameDrawn(report());
    advance(SETTLE_MS);
    advance(SETTLE_MS);
    expect(order).toEqual(['asked', 'frame']);
    expect(governor.state).toBe('moving');
    governor.frameStarted();
    governor.frameDrawn(report());
    advance(SETTLE_MS);
    expect(order).toEqual(['asked', 'frame', 'asked', 'settled']);
    advance(10 * SETTLE_MS);
    expect(order).toHaveLength(4);
  });

  it('readies the loop for a settle that refines, and owes it no frame but the refined one', () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    const order: string[] = [];
    governor.attach({
      onChange: () => undefined,
      framePending: () => false,
      requestFrame: () => order.push('frame'),
      beforeRefine: () => order.push('refine'),
      beforeSettle: () => order.push('asked') > 0,
    });
    governor.setSetting('auto');
    governor.setBeautifulReady(true);
    order.length = 0;
    governor.frameStarted();
    governor.frameDrawn(report());
    advance(SETTLE_MS);
    expect(order).toEqual(['refine', 'asked', 'frame']);
    governor.frameStarted();
    governor.frameDrawn(report());
    advance(10 * SETTLE_MS);
    expect(order).toEqual(['refine', 'asked', 'frame']);
    expect(governor.state).toBe('settled');
  });

  it('marks the canvas with the tier on screen as soon as a frame changes it', () => {
    const { governor, advance, frame, seen, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    drawRequested();
    governor.setMoving('walk', true);
    frame(16);
    frame(16);
    governor.setMoving('walk', false);
    advance(SETTLE_MS);
    drawRequested();
    expect(seen).toEqual([
      'moving/beautiful',
      'settled/beautiful',
      'moving/beautiful',
      'moving/fast',
      'moving/beautiful',
      'settled/beautiful',
    ]);
  });

  it('`auto` refines again after the next input, and its frames meanwhile are fast', () => {
    const { governor, advance, frame, tiers, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    drawRequested();
    expect(tiers).toEqual(['fast', 'beautiful']);
    frame(1000);
    expect(governor.state).toBe('moving');
    advance(SETTLE_MS);
    drawRequested();
    expect(tiers).toEqual(['fast', 'beautiful', 'fast', 'beautiful']);
    expect(governor.perf().refinedFrames).toBe(2);
  });

  it('`auto`: input before the refined frame is drawn makes that frame a fast one', () => {
    const { governor, advance, frame, tiers, loop, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    expect(loop.requests).toBe(1);
    governor.setMoving('orbit', true);
    drawRequested();
    expect(tiers).toEqual(['fast', 'fast']);
    expect(governor.state).toBe('moving');
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    drawRequested();
    expect(tiers.at(-1)).toBe('beautiful');
    expect(governor.state).toBe('settled');
  });

  it('the refined frame is not a moving frame time', () => {
    const { governor, advance, frame, drawRequested } = setup({ setting: 'auto', ready: true });
    frame(0);
    frame(16);
    advance(SETTLE_MS);
    drawRequested(250);
    expect(governor.perf()).toMatchObject({ medianFrameMs: 16, p95FrameMs: 16 });
  });

  it('frames turn beautiful when the chunk arrives, with a frame of their own', () => {
    const { governor, advance, frame, tiers, loop, drawRequested } = setup({
      setting: 'beautiful',
    });
    frame(0);
    advance(SETTLE_MS);
    expect(tiers).toEqual(['fast']);
    governor.setBeautifulReady(true);
    expect(loop.requests).toBe(1);
    drawRequested();
    expect(tiers).toEqual(['fast', 'beautiful']);
  });

  it('a chosen setting draws a frame in it', () => {
    const { governor, advance, frame, tiers, loop, drawRequested } = setup({
      setting: 'fast',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    governor.setSetting('beautiful');
    expect(loop.requests).toBe(1);
    drawRequested();
    expect(tiers).toEqual(['fast', 'beautiful']);
  });
});

describe('waiting for the GPU', () => {
  function slowGpu(setting: Quality) {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    const waits: (() => void)[] = [];
    let requests = 0;
    governor.attach({
      onChange: () => undefined,
      framePending: () => false,
      requestFrame: () => requests++,
      whenDrawn: (done) => waits.push(done),
    });
    governor.setSetting(setting);
    governor.setBeautifulReady(true);
    const frame = () => {
      const tier = governor.frameStarted();
      governor.frameDrawn(report());
      return tier;
    };
    const gpuDone = () => waits.splice(0).forEach((done) => done());
    return { governor, advance, frame, gpuDone, requested: () => requests };
  }

  it('the view settles only when the GPU has drawn the last frame', () => {
    const { governor, advance, frame, gpuDone } = slowGpu('beautiful');
    frame();
    advance(SETTLE_MS);
    expect(governor.state).toBe('moving');
    advance(3000);
    expect(governor.state).toBe('moving');
    gpuDone();
    expect(governor.state).toBe('settled');
  });

  it("the refined frame's time runs until the GPU has drawn it, and then the view settles", () => {
    const { governor, advance, frame, gpuDone, requested } = slowGpu('auto');
    frame();
    const before = requested();
    advance(SETTLE_MS);
    expect(requested()).toBe(before + 1);
    expect(frame()).toBe('beautiful');
    advance(700);
    expect(governor.state).toBe('moving');
    expect(governor.perf().refinedFrameMs).toBeUndefined();
    gpuDone();
    expect(governor.state).toBe('settled');
    expect(governor.perf()).toMatchObject({ refinedFrameMs: 700, refinedFrames: 1 });
  });

  it('a frame that comes while the settle waits for the GPU is not a moving frame time', () => {
    const { governor, advance, frame, gpuDone } = slowGpu('beautiful');
    frame();
    advance(16);
    frame();
    advance(SETTLE_MS + 5000);
    frame();
    advance(16);
    frame();
    gpuDone();
    expect(governor.perf()).toMatchObject({ medianFrameMs: 16, p95FrameMs: 16 });
  });

  it('a frame or input that overtakes the wait keeps the view moving', () => {
    const { governor, advance, frame, gpuDone } = slowGpu('beautiful');
    frame();
    advance(SETTLE_MS);
    frame();
    gpuDone();
    expect(governor.state).toBe('moving');
    advance(SETTLE_MS);
    governor.setMoving('orbit', true);
    gpuDone();
    expect(governor.state).toBe('moving');
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    gpuDone();
    expect(governor.state).toBe('settled');
  });
});
