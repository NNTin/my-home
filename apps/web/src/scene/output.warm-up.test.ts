import {
  PerspectiveCamera,
  Scene,
  type Vector2,
  type WebGLExtensions,
  type WebGLInfo,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScope } from '../scope/scope';
import { FrameOutput } from './output';
import { compileSteps } from './warm-up';

type Renderer = ConstructorParameters<typeof FrameOutput>[0];

const TIMEOUT_EXPIRED = 0x911b;
const CONDITION_SATISFIED = 0x911c;
const GPU_BUSY_MS = 8000;
const QUIET_MS = 5000;
const SYNC: WebGLSync = {};

function rig() {
  const links: number[] = [];
  let busyUntil = GPU_BUSY_MS;
  const finish = vi.fn();
  const context: Partial<WebGL2RenderingContext> = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    TIMEOUT_EXPIRED,
    fenceSync: () => SYNC,
    flush: () => undefined,
    clientWaitSync: () => (performance.now() >= busyUntil ? CONDITION_SATISFIED : TIMEOUT_EXPIRED),
    deleteSync: () => undefined,
    finish,
  };
  const programs = [0, 1].map(() => ({
    getUniforms: () => {
      links.push(Math.round(performance.now()));
      busyUntil = performance.now() + GPU_BUSY_MS;
    },
  }));
  const extensions: Partial<WebGLExtensions> = { has: () => false };
  const info: Partial<WebGLInfo> = { programs: programs as WebGLInfo['programs'] };
  const fake: Partial<Renderer> = {
    extensions: extensions as WebGLExtensions,
    info: info as WebGLInfo,
    getContext: () => context as WebGL2RenderingContext,
    getDrawingBufferSize: (size: Vector2) => size.set(64, 32),
    setRenderTarget: () => undefined,
    compileAsync: async () => new Scene(),
    initTexture: () => undefined,
  };
  const scope = createScope();
  const gaveUp = { count: 0 };
  const steps = compileSteps(
    scope,
    QUIET_MS,
    () => void (gaveUp.count += 1),
    () => true,
  );
  return { output: new FrameOutput(fake as Renderer), steps, links, finish, scope, gaveUp };
}

afterEach(() => void vi.useRealTimers());

describe('the warm-up without parallel shader compile', () => {
  it('waits for an idle GPU before each link, never blocking the page on finish nor giving up while the GPU works', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'],
    });
    const { output, steps, links, finish, scope, gaveUp } = rig();
    let ticks = 0;
    scope.every(100, () => void (ticks += 1));
    const compile = { done: false };
    void (async () => {
      await output.compile(new Scene(), new PerspectiveCamera(), steps);
      compile.done = true;
    })();
    await vi.advanceTimersByTimeAsync(GPU_BUSY_MS - 200);
    expect(links).toEqual([]);
    expect(ticks).toBeGreaterThanOrEqual(GPU_BUSY_MS / 100 - 5);
    await vi.advanceTimersByTimeAsync(2 * GPU_BUSY_MS + 500);
    scope.end();
    expect(compile.done).toBe(true);
    const [first = 0, second = 0] = links;
    expect(links).toHaveLength(2);
    expect(first).toBeGreaterThanOrEqual(GPU_BUSY_MS);
    expect(second - first).toBeGreaterThanOrEqual(GPU_BUSY_MS);
    expect(finish).not.toHaveBeenCalled();
    expect(gaveUp.count).toBe(0);
  });
});
