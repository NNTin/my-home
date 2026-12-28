import { HomeModel } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import type { SpotsInput } from './spots-check';
import { spotsClient } from './spots-client';
import type { FromSpotsWorker, ToSpotsWorker } from './spots-messages';

class FakeWorker {
  static last: FakeWorker | undefined;
  onmessage: ((event: { data: FromSpotsWorker }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  sent: ToSpotsWorker[] = [];
  terminated = false;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(message: ToSpotsWorker) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: FromSpotsWorker) {
    this.onmessage?.({ data });
  }
}

const input: SpotsInput = {
  model: HomeModel.parse(structuredClone(realHomeJson)),
  placements: [],
  answer: { spots: [], agents: [] },
};
const worker = () => {
  if (!FakeWorker.last) throw new Error('no worker');
  return FakeWorker.last;
};

afterEach(() => vi.unstubAllGlobals());

describe('the spots worker client', () => {
  it('asks for the check, then answers each path by its id', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const spots = spotsClient(input);
    expect(worker().sent).toEqual([{ kind: 'check', input }]);
    worker().reply({ kind: 'checked', checked: { issues: [], start: 'arrive' } });
    expect(await spots.checked).toEqual({ issues: [], start: 'arrive' });
    const first = spots.path('a', 'b');
    const second = spots.path('b', 'c');
    expect(worker().sent.slice(1)).toEqual([
      { kind: 'path', id: 0, from: 'a', to: 'b' },
      { kind: 'path', id: 1, from: 'b', to: 'c' },
    ]);
    const path = { hops: [], points: [], length: 2, levels: ['ground-floor'] };
    worker().reply({ kind: 'path', id: 1, path });
    worker().reply({ kind: 'path', id: 0, path: undefined });
    expect(await second).toEqual(path);
    expect(await first).toBeUndefined();
    spots.close();
    expect(worker().terminated).toBe(true);
  });

  it('fails the check when the worker fails', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const spots = spotsClient(input);
    worker().reply({ kind: 'failed', message: 'no home' });
    await expect(spots.checked).rejects.toThrow('no home');
  });
});
