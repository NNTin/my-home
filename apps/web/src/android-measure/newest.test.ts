import { describe, expect, it } from 'vitest';
import { createScope } from '../scope/scope';
import { nativeClient, type Port } from './client';
import { analyseNewest } from './newest';

interface Kept {
  captureId: string;
  state: 'ready' | 'uploaded' | 'discarded' | 'failed';
  createdAtMs: number;
  principal: string;
}

const NOW = 10_000_000;
const ANALYSABLE = new Set(['ready']);
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const summary = (kept: Kept) => ({
  captureId: kept.captureId,
  state: kept.state,
  bytes: kept.state === 'failed' ? 0 : 5000,
  sha256: kept.state === 'failed' ? null : 'a'.repeat(64),
  ageMs: NOW - kept.createdAtMs,
  lastFailure: kept.state === 'failed' ? 'camera-unavailable' : null,
});

const newestOf = (records: Kept[]) =>
  records
    .filter((kept) => ANALYSABLE.has(kept.state))
    .sort((a, b) => b.createdAtMs - a.createdAtMs || (a.captureId < b.captureId ? 1 : -1))[0];

function phone(records: Kept[], principal = 'owner') {
  const listeners = new Set<(text: string) => void>();
  const methods: string[] = [];
  const mine = () => records.filter((kept) => kept.principal === principal);
  const result = (method: string, params: { captureId?: string }) => {
    if (method === 'captures.list') return { captures: mine().map(summary) };
    if (method === 'captures.newest') {
      const newest = newestOf(mine());
      return { capture: newest ? summary(newest) : null };
    }
    if (method === 'vision.analyze')
      return {
        captureId: params.captureId,
        analyser: { library: 'mlkit', labeler: '17.0.9', detector: '17.0.2' },
        inputSha256: 'a'.repeat(64),
        imageWidthPx: 1600,
        imageHeightPx: 1200,
        labels: [],
        objects: [],
        elapsedMs: 5,
      };
    throw new Error(`the phone has no ${method}`);
  };
  const port: Port = {
    post(text) {
      const request = JSON.parse(text) as { id: string; method: string; params: object };
      methods.push(request.method);
      const reply = {
        protocol: 1,
        id: request.id,
        ok: true,
        result: result(request.method, request.params),
      };
      queueMicrotask(() => listeners.forEach((listener) => listener(JSON.stringify(reply))));
      return true;
    },
    lost: () => undefined,
    onText(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let n = 0;
  const app = nativeClient(port, createScope(), () => uuid(1_000_000 + n++));
  return { app, methods };
}

const terminal = (count: number, newerThan: number): Kept[] =>
  Array.from({ length: count }, (_, index) => ({
    captureId: uuid(index + 1),
    state: index % 2 ? 'uploaded' : 'discarded',
    createdAtMs: newerThan + 1 + index,
    principal: 'owner',
  }));

const eligible: Kept = {
  captureId: uuid(9_999),
  state: 'ready',
  createdAtMs: 1_000,
  principal: 'owner',
};

describe('the newest photo the page analyses', () => {
  it('is none at 0 records', async () => {
    await expect(analyseNewest(phone([]).app)).rejects.toThrow('no photo of this account');
  });

  it('is the one eligible capture at 1 record', async () => {
    await expect(analyseNewest(phone([eligible]).app)).resolves.toMatchObject({
      captureId: eligible.captureId,
    });
  });

  it('is found behind 499 newer terminal records, 500 in all', async () => {
    const { app } = phone([eligible, ...terminal(499, eligible.createdAtMs)]);
    await expect(analyseNewest(app)).resolves.toMatchObject({ captureId: eligible.captureId });
  });

  it('is found behind 500 newer terminal records, 501 in all', async () => {
    const { app } = phone([eligible, ...terminal(500, eligible.createdAtMs)]);
    await expect(analyseNewest(app)).resolves.toMatchObject({ captureId: eligible.captureId });
  });

  it('is none when 501 records hold no eligible capture', async () => {
    await expect(analyseNewest(phone(terminal(501, 0)).app)).rejects.toThrow(
      'no photo of this account',
    );
  });
});
