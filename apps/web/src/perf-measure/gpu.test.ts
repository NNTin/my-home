import { describe, expect, it } from 'vitest';
import { gpuName, gpuTimer, type TimerGl } from './gpu';

const TIME = 0x88bf;
const DISJOINT = 0x8fbb;

function fakeGl({ timer = true, disjoint = false } = {}) {
  let made = 0;
  const state = {
    ready: new Map<number, number>(),
    began: [] as number[],
    ended: 0,
    deleted: [] as number[],
    disjoint,
  };
  const gl: TimerGl = {
    QUERY_RESULT: 1,
    QUERY_RESULT_AVAILABLE: 2,
    RENDERER: 3,
    getExtension: (name) =>
      name === 'EXT_disjoint_timer_query_webgl2' && timer
        ? { TIME_ELAPSED_EXT: TIME, GPU_DISJOINT_EXT: DISJOINT }
        : null,
    getParameter: (name) => (name === DISJOINT ? state.disjoint : 'ANGLE (SwiftShader)'),
    createQuery: () => ++made,
    deleteQuery: (query) => void state.deleted.push(Number(query)),
    beginQuery: (_target, query) => void state.began.push(Number(query)),
    endQuery: () => void (state.ended += 1),
    getQueryParameter: (query, name) =>
      name === 2 ? state.ready.has(Number(query)) : state.ready.get(Number(query)),
  };
  return { gl, state };
}

describe('the GPU time of a frame', () => {
  it('is not measured where the browser has no timer query', () => {
    const { gl, state } = fakeGl({ timer: false });
    const timer = gpuTimer(gl);
    timer.begin();
    timer.end();
    expect(timer.supported).toBe(false);
    expect(timer.take()).toEqual([]);
    expect(state.began).toEqual([]);
    expect(gpuTimer(undefined).supported).toBe(false);
  });

  it('says how many frames the GPU has not answered yet, so a run can wait for them', () => {
    const { gl, state } = fakeGl();
    const timer = gpuTimer(gl);
    expect(timer.pending()).toBe(0);
    timer.begin();
    timer.end();
    timer.begin();
    timer.end();
    expect(timer.pending()).toBe(2);
    state.ready.set(1, 6_500_000);
    expect(timer.pending()).toBe(1);
    state.ready.set(2, 8_000_000);
    expect(timer.pending()).toBe(0);
    expect(timer.take()).toEqual([6.5, 8]);
    expect(gpuTimer(undefined).pending()).toBe(0);
  });

  it('is read in milliseconds once the GPU has answered, each frame once', () => {
    const { gl, state } = fakeGl();
    const timer = gpuTimer(gl);
    timer.begin();
    timer.end();
    timer.begin();
    timer.end();
    expect(timer.take()).toEqual([]);
    state.ready.set(1, 6_500_000);
    expect(timer.take()).toEqual([6.5]);
    expect(timer.take()).toEqual([]);
    state.ready.set(2, 8_000_000);
    timer.begin();
    expect(timer.take()).toEqual([8]);
    expect(state.deleted).toEqual([1, 2]);
  });

  it('drops a time the GPU says was interrupted', () => {
    const { gl, state } = fakeGl({ disjoint: true });
    const timer = gpuTimer(gl);
    timer.begin();
    timer.end();
    state.ready.set(1, 6_500_000);
    expect(timer.take()).toEqual([]);
    expect(state.deleted).toEqual([1]);
  });

  it('never opens a second query inside one, nor more than eight that wait', () => {
    const { gl, state } = fakeGl();
    const timer = gpuTimer(gl);
    timer.begin();
    timer.begin();
    expect(state.began).toEqual([1]);
    timer.end();
    timer.end();
    expect(state.ended).toBe(1);
    for (let i = 0; i < 12; i++) {
      timer.begin();
      timer.end();
    }
    expect(state.began).toHaveLength(8);
  });

  it('gives its queries back when it ends', () => {
    const { gl, state } = fakeGl();
    const timer = gpuTimer(gl);
    timer.begin();
    timer.end();
    timer.begin();
    timer.dispose();
    expect(state.deleted).toEqual([1, 2]);
    expect(state.ended).toBe(2);
  });
});

describe('the name of the GPU', () => {
  it('is the unmasked one where the browser tells it', () => {
    const gl = {
      RENDERER: 3,
      getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 9 }),
      getParameter: (name: number) => (name === 9 ? ' Mali-G715 ' : 'WebKit WebGL'),
    };
    expect(gpuName(gl)).toBe('Mali-G715');
  });

  it('is what the context says otherwise, and nothing when it says nothing', () => {
    const masked = { RENDERER: 3, getExtension: () => null, getParameter: () => 'WebKit WebGL' };
    expect(gpuName(masked)).toBe('WebKit WebGL');
    const silent = { RENDERER: 3, getExtension: () => null, getParameter: () => '' };
    expect(gpuName(silent)).toBeUndefined();
  });
});
