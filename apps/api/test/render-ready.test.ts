import { describe, expect, it } from 'vitest';
import { createRenderWatch, RENDER_CHECK_MS } from '../src/core/render-ready';

const RELEASE = '0.1.0-staging.9+51c71a2e5d00';
const settled = () => new Promise((resolve) => setImmediate(resolve));

function watching(answers: (() => Response | Promise<Response>)[]) {
  let clock = 0;
  const asked: string[] = [];
  const state = createRenderWatch({
    url: 'http://render:3100',
    release: RELEASE,
    now: () => clock,
    fetch: async (url) => {
      asked.push(String(url));
      const answer = answers[Math.min(asked.length, answers.length) - 1];
      if (!answer) throw new Error('no answer');
      return answer();
    },
  });
  return {
    asked,
    async after(ms: number) {
      clock += ms;
      state();
      await settled();
      return state();
    },
  };
}

const health = (release: string | null, status = 200) =>
  Response.json({ status: 'ok', release, waiting: 0 }, { status });
const refused = () => Promise.reject(new TypeError('fetch failed'));

describe('the render service of this release', () => {
  it('is starting while its pod is being replaced: nothing answers, then it is ready', async () => {
    const watch = watching([refused, refused, () => health(RELEASE)]);
    expect(await watch.after(0)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('ready');
    expect(watch.asked).toEqual(Array(3).fill('http://render:3100/health'));
  });

  it('is starting while the pod of the release before still answers, or one that states none', async () => {
    const watch = watching([
      () => health('0.1.0-staging.8+bbbbbbbbbbbb'),
      () => health(null),
      () => health(RELEASE),
    ]);
    expect(await watch.after(0)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('ready');
  });

  it('is starting again once a ready one stops answering, or answers an error or no JSON', async () => {
    const watch = watching([
      () => health(RELEASE),
      refused,
      () => health(RELEASE),
      () => health(RELEASE, 503),
      () => new Response('<html>', { status: 200 }),
    ]);
    expect(await watch.after(0)).toBe('ready');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('ready');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS)).toBe('starting');
  });

  it('asks no more often than its interval, and never makes the caller wait', async () => {
    const watch = watching([() => new Promise<Response>(() => {})]);
    expect(await watch.after(0)).toBe('starting');
    expect(await watch.after(RENDER_CHECK_MS * 10)).toBe('starting');
    expect(watch.asked).toHaveLength(1);
    const quick = watching([() => health(RELEASE)]);
    await quick.after(0);
    await quick.after(RENDER_CHECK_MS - 1);
    expect(quick.asked).toHaveLength(1);
    await quick.after(1);
    expect(quick.asked).toHaveLength(2);
  });
});
