import { describe, expect, it, vi } from 'vitest';
import { box } from '../catalog/parts';
import {
  workerRender,
  type FromThumbnailWorker,
  type RenderWorker,
  type ToThumbnailWorker,
} from './workerRender';

const parts = [box([0, 0.5, 0], [1, 1, 1], '#ffffff', 'body')];
const png = (text: string) => new Blob([text], { type: 'image/png' });

function fakeWorker(post?: (message: ToThumbnailWorker) => void) {
  const asked: ToThumbnailWorker[] = [];
  const worker: RenderWorker & { ended: boolean } = {
    onmessage: null,
    onerror: null,
    ended: false,
    postMessage(message) {
      post?.(message);
      asked.push(message);
    },
    terminate() {
      worker.ended = true;
    },
  };
  const answer = (data: FromThumbnailWorker) =>
    worker.onmessage?.(new MessageEvent('message', { data }));
  const fail = (message: string) => worker.onerror?.(new ErrorEvent('error', { message }));
  return { worker, asked, answer, fail };
}

describe('thumbnails rendered in a worker', () => {
  it('asks the worker, started once, and gives each caller its own picture', async () => {
    const { worker, asked, answer } = fakeWorker();
    const start = vi.fn(() => worker);
    const onPage = vi.fn();
    const render = workerRender(start, onPage);
    const first = render(parts);
    const second = render(parts);
    expect(asked.map(({ id }) => id)).toEqual([1, 2]);
    expect(asked[0]?.parts).toBe(parts);
    answer({ id: 2, blob: png('second') });
    answer({ id: 1, blob: png('first') });
    expect(await (await first).text()).toBe('first');
    expect(await (await second).text()).toBe('second');
    expect(start).toHaveBeenCalledTimes(1);
    expect(onPage).not.toHaveBeenCalled();
  });

  it('starts no worker before a thumbnail is asked for', () => {
    const start = vi.fn(() => fakeWorker().worker);
    workerRender(start, vi.fn());
    expect(start).not.toHaveBeenCalled();
  });

  it('renders on the page the one thumbnail the worker could not, and asks the worker again', async () => {
    const { worker, asked, answer } = fakeWorker();
    const onPage = vi.fn(() => Promise.resolve(png('page')));
    const render = workerRender(() => worker, onPage);
    const failed = render(parts);
    answer({ id: 1, error: 'A finish texture of the thumbnail could not be loaded' });
    expect(await (await failed).text()).toBe('page');
    const next = render(parts);
    answer({ id: 2, blob: png('worker') });
    expect(await (await next).text()).toBe('worker');
    expect(asked).toHaveLength(2);
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(worker.ended).toBe(false);
  });

  it('says where each thumbnail was rendered', async () => {
    const { worker, answer } = fakeWorker();
    const by: string[] = [];
    const render = workerRender(
      () => worker,
      () => Promise.resolve(png('page')),
      (where) => by.push(where),
    );
    const first = render(parts);
    answer({ id: 1, blob: png('worker') });
    await first;
    const second = render(parts);
    answer({ id: 2, error: 'no WebGL in this worker' });
    await second;
    expect(by).toEqual(['worker', 'page']);
  });

  it('renders on the page from then on once the worker has stopped', async () => {
    const { worker, asked, fail } = fakeWorker();
    const start = vi.fn(() => worker);
    const onPage = vi.fn(() => Promise.resolve(png('page')));
    const render = workerRender(start, onPage);
    const waiting = [render(parts), render(parts)];
    fail('out of memory');
    expect(await Promise.all(waiting.map(async (blob) => (await blob).text()))).toEqual([
      'page',
      'page',
    ]);
    expect(worker.ended).toBe(true);
    expect(await (await render(parts)).text()).toBe('page');
    expect(asked).toHaveLength(2);
    expect(start).toHaveBeenCalledTimes(1);
    expect(onPage).toHaveBeenCalledTimes(3);
  });

  it('renders on the page where a worker cannot be started', async () => {
    const start = vi.fn((): RenderWorker => {
      throw new Error('workers are blocked');
    });
    const onPage = vi.fn(() => Promise.resolve(png('page')));
    const render = workerRender(start, onPage);
    expect(await (await render(parts)).text()).toBe('page');
    expect(await (await render(parts)).text()).toBe('page');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('renders on the page parts the worker cannot be sent', async () => {
    const { worker } = fakeWorker(() => {
      throw new DOMException('could not be cloned', 'DataCloneError');
    });
    const onPage = vi.fn(() => Promise.resolve(png('page')));
    const render = workerRender(() => worker, onPage);
    expect(await (await render(parts)).text()).toBe('page');
    expect(worker.ended).toBe(true);
  });

  it('ignores an answer nobody waits for', async () => {
    const { worker, answer } = fakeWorker();
    const render = workerRender(() => worker, vi.fn());
    const asked = render(parts);
    answer({ id: 7, blob: png('stray') });
    answer({ id: 1, blob: png('mine') });
    answer({ id: 1, blob: png('twice') });
    expect(await (await asked).text()).toBe('mine');
  });
});
