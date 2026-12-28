import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import type { RequestOptions } from 'node:https';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HomeId } from '@my-home/shared';
import { LiveSnapshot, privateLeak, serviceStatus } from '@my-home/shared/live';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { homeStore } from '../src/db/homes';
import { purgeHome } from '../src/db/purge';
import { readHomeFile } from '../src/db/seed';
import {
  BACKUP_READ_EVERY_MS,
  inCluster,
  type KubeApi,
  type KubeAnswer,
  type KubeRequest,
  type KubeResponse,
  readBackups,
  watchBackups,
} from '../src/live/backups';
import { mockHomeFile } from './fixtures';
import { createTestApp, injector } from './helpers';
import { manualClock } from './live-clock';

const NAMESPACE = 'my-home-staging';
const JOBS = `/apis/batch/v1/namespaces/${NAMESPACE}/jobs`;
const boxes = serviceStatus('backups')?.statusIds ?? [];

const job = (owner: string, status: Record<string, unknown>) => ({
  metadata: { name: `${owner}-29000000`, ownerReferences: [{ kind: 'CronJob', name: owner }] },
  spec: { template: {} },
  status,
});
const jobList = (...items: unknown[]) => ({ kind: 'JobList', apiVersion: 'batch/v1', items });
const succeeded = (at: string) => job('postgres-backup', { succeeded: 1, completionTime: at });
const failed = (at: string) =>
  job('postgres-backup', {
    failed: 1,
    conditions: [{ type: 'Failed', status: 'True', lastTransitionTime: at }],
  });

type Mode = 'answer' | 'silent' | 'broken' | 'refused';

function fakeKubeApi() {
  const seen: Record<string, unknown>[] = [];
  const state = {
    token: 'token-1',
    answer: jobList() as unknown,
    status: 200 as number | undefined,
    body: undefined as string | undefined,
    mode: 'answer' as Mode,
  };
  const answer = (options: RequestOptions): [number | undefined, string] => {
    const { authorization } = options.headers as Record<string, string | undefined>;
    if (authorization !== `Bearer ${state.token}`)
      return [401, JSON.stringify({ kind: 'Status', code: 401 })];
    if (options.method !== 'GET' || options.path !== JOBS)
      return [403, JSON.stringify({ kind: 'Status', code: 403 })];
    return [state.status, state.body ?? JSON.stringify(state.answer)];
  };
  const chunks = function* (text: string) {
    const bytes = Buffer.from(text);
    for (let at = 0; at < bytes.length; at += 64 * 1024) yield bytes.subarray(at, at + 64 * 1024);
  };
  const request = (options: RequestOptions, answered: (res: KubeResponse) => void): KubeRequest => {
    const req = Object.assign(new EventEmitter(), {
      destroy: (error?: Error) => error && req.emit('error', error),
      end: () =>
        setImmediate(() => {
          const { host, port, path: asked, ca, headers, timeout } = options;
          seen.push({
            host,
            port,
            path: asked,
            ca,
            timeout,
            ...(headers as Record<string, unknown>),
          });
          if (state.mode === 'silent') return void req.emit('timeout');
          if (state.mode === 'refused') return void req.emit('error', new Error('ECONNREFUSED'));
          const [status, body] = answer(options);
          if (state.mode === 'broken') {
            const res = Object.assign(new Readable({ read() {} }), { statusCode: status });
            answered(res);
            res.push(Buffer.from(body.slice(0, 8)));
            res.emit('error', new Error('ECONNRESET'));
            return;
          }
          answered(Object.assign(Readable.from(chunks(body)), { statusCode: status }));
        }),
    });
    return req;
  };
  return { request, seen, state };
}

describe('the backup Jobs, read through the Kubernetes API with the pod’s ServiceAccount', () => {
  const kube = fakeKubeApi();
  let dir: string;
  let api: KubeApi;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'serviceaccount-'));
    writeFileSync(path.join(dir, 'token'), 'token-1\n');
    writeFileSync(path.join(dir, 'ca.crt'), 'not a real CA');
    writeFileSync(path.join(dir, 'namespace'), `${NAMESPACE}\n`);
    api = await inCluster({
      env: { KUBERNETES_SERVICE_HOST: 'kubernetes.test', KUBERNETES_SERVICE_PORT: '6443' },
      dir,
      request: kube.request,
    });
  });

  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
  });

  afterEach(() => {
    Object.assign(kube.state, {
      answer: jobList(),
      status: 200,
      body: undefined,
      mode: 'answer',
    });
  });

  it('lists the Jobs of its own namespace with its token, and maps the newest night onto every box', async () => {
    kube.state.answer = jobList(
      succeeded('2026-12-26T03:31:00Z'),
      failed('2026-12-27T03:40:00Z'),
      job('storage-check', { succeeded: 1, completionTime: '2026-12-28T03:31:00Z' }),
    );
    const observed = await readBackups(api);
    expect(kube.seen.at(-1)).toEqual({
      host: 'kubernetes.test',
      port: 6443,
      path: JOBS,
      ca: 'not a real CA',
      timeout: 10_000,
      authorization: 'Bearer token-1',
      accept: 'application/json',
    });
    expect(api.namespace).toBe(NAMESPACE);
    expect(observed).toEqual({
      service: 'backups',
      observedAt: '2026-12-27T03:40:00.000Z',
      status: boxes.map((statusId) => ({ statusId, state: 'down' })),
    });
  });

  it('reads the token again for every request, as the kubelet rotates it', async () => {
    kube.state.token = 'token-2';
    writeFileSync(path.join(dir, 'token'), 'token-2');
    kube.state.answer = jobList(succeeded('2026-12-28T03:31:00Z'));
    expect((await readBackups(api))?.status.every(({ state }) => state === 'ok')).toBe(true);
    expect(kube.seen.at(-1)?.authorization).toBe('Bearer token-2');
  });

  it('has no result before a night finished, and fails on a refusal or an answer of another shape', async () => {
    kube.state.answer = jobList(job('postgres-backup', { active: 1 }));
    expect(await readBackups(api)).toBeUndefined();
    kube.state.status = 403;
    await expect(readBackups(api)).rejects.toThrow(/answered 403/);
    kube.state.status = 200;
    kube.state.answer = { kind: 'Status', code: 500 };
    await expect(readBackups(api)).rejects.toThrow();
  });

  it('reads an answer that comes in many pieces, up to 4 MiB, and refuses a larger one', async () => {
    const MAX = 4 * 1024 * 1024;
    const night = JSON.stringify(jobList(succeeded('2026-12-28T03:31:00Z')));
    const padded = (length: number) =>
      `${night.slice(0, -1)},"pad":"${'x'.repeat(length - night.length - 9)}"}`;
    kube.state.body = padded(MAX);
    expect(Buffer.byteLength(kube.state.body)).toBe(MAX);
    expect((await readBackups(api))?.observedAt).toBe('2026-12-28T03:31:00.000Z');
    kube.state.body = padded(MAX + 1);
    await expect(readBackups(api)).rejects.toThrow(/more than 4194304 bytes/);
  });

  it('fails when the Kubernetes API gives no answer, breaks off, or cannot be reached', async () => {
    kube.state.mode = 'silent';
    await expect(readBackups(api)).rejects.toThrow(/no answer within 10000 ms/);
    kube.state.mode = 'broken';
    await expect(readBackups(api)).rejects.toThrow(/ECONNRESET/);
    kube.state.mode = 'refused';
    await expect(readBackups(api)).rejects.toThrow(/ECONNREFUSED/);
  });

  it('takes an answer without a status code as no answer', async () => {
    kube.state.status = undefined;
    await expect(readBackups(api)).rejects.toThrow(/answered 0 /);
  });

  it('reaches the Kubernetes API on port 443 when the kubelet sets no port', async () => {
    const plain = await inCluster({
      env: { KUBERNETES_SERVICE_HOST: 'kubernetes.test' },
      dir,
      request: kube.request,
    });
    await readBackups(plain);
    expect(kube.seen.at(-1)).toMatchObject({ host: 'kubernetes.test', port: 443 });
  });

  it('is not in a cluster without the address the kubelet sets, or without the mounted files', async () => {
    await expect(inCluster({ env: {}, dir })).rejects.toThrow(/not in a cluster/);
    await expect(
      inCluster({ env: { KUBERNETES_SERVICE_HOST: '127.0.0.1' }, dir: path.join(dir, 'none') }),
    ).rejects.toThrow(/ENOENT/);
  });
});

describe('the watch of the backup Jobs', () => {
  const answering = (answers: (() => KubeAnswer)[]) => {
    let asked = 0;
    const api: KubeApi = {
      namespace: NAMESPACE,
      get: async () => {
        const answer = answers[Math.min(asked, answers.length - 1)];
        asked += 1;
        if (!answer) throw new Error('no answer');
        return answer();
      },
    };
    return { api, asked: () => asked };
  };
  const ok = (body: unknown) => () => ({ status: 200, body: JSON.stringify(body) });

  it('reads at once and every few minutes, publishes each result, and keeps going after a failure', async () => {
    const clock = manualClock();
    const { api, asked } = answering([
      ok(jobList(succeeded('2026-12-28T03:31:00Z'))),
      () => {
        throw new Error('connection refused');
      },
      ok(jobList(failed('2026-12-29T03:40:00Z'))),
    ]);
    const published: string[] = [];
    const failures: unknown[] = [];
    const stop = watchBackups(clock, {
      kube: async () => api,
      publish: (observed) => published.push(`${observed.observedAt} ${observed.status[0]?.state}`),
      failed: (error) => failures.push(error),
    });
    await vi.waitFor(() => expect(published).toEqual(['2026-12-28T03:31:00.000Z ok']));
    clock.advance(BACKUP_READ_EVERY_MS);
    await vi.waitFor(() => expect(failures).toHaveLength(1));
    clock.advance(BACKUP_READ_EVERY_MS);
    await vi.waitFor(() => expect(published).toHaveLength(2));
    expect(published[1]).toBe('2026-12-29T03:40:00.000Z down');
    stop();
    clock.advance(10 * BACKUP_READ_EVERY_MS);
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked()).toBe(3);
  });

  it('tries the ServiceAccount files again when they could not be read', async () => {
    const clock = manualClock();
    const { api } = answering([ok(jobList(succeeded('2026-12-28T03:31:00Z')))]);
    let tries = 0;
    const published: unknown[] = [];
    const failures: unknown[] = [];
    watchBackups(clock, {
      kube: async () => {
        tries += 1;
        if (tries === 1) throw new Error('ENOENT');
        return api;
      },
      publish: (observed) => published.push(observed),
      failed: (error) => failures.push(error),
    });
    await vi.waitFor(() => expect(failures).toHaveLength(1));
    clock.advance(BACKUP_READ_EVERY_MS);
    await vi.waitFor(() => expect(published).toHaveLength(1));
    expect(tries).toBe(2);
  });
  it('waits exactly the interval between two reads', async () => {
    const clock = manualClock();
    const { api, asked } = answering([ok(jobList())]);
    watchBackups(clock, { kube: async () => api, publish: () => {} });
    await vi.waitFor(() => expect(asked()).toBe(1));
    await new Promise((resolve) => setImmediate(resolve));
    clock.advance(BACKUP_READ_EVERY_MS - 1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked()).toBe(1);
    clock.advance(1);
    await vi.waitFor(() => expect(asked()).toBe(2));
  });

  it('publishes nothing that is answered after it stopped, and reads no more', async () => {
    const clock = manualClock();
    let answer = (_: KubeAnswer) => {};
    let asked = 0;
    const api: KubeApi = {
      namespace: NAMESPACE,
      get: () => {
        asked += 1;
        return new Promise((resolve) => (answer = resolve));
      },
    };
    const published: unknown[] = [];
    const stop = watchBackups(clock, { kube: async () => api, publish: (o) => published.push(o) });
    await vi.waitFor(() => expect(asked).toBe(1));
    stop();
    answer(ok(jobList(succeeded('2026-12-28T03:31:00Z')))());
    await new Promise((resolve) => setImmediate(resolve));
    clock.advance(10 * BACKUP_READ_EVERY_MS);
    await new Promise((resolve) => setImmediate(resolve));
    expect(published).toEqual([]);
    expect(asked).toBe(1);
  });

  it('keeps reading after a failure when nobody listens for failures', async () => {
    const clock = manualClock();
    const { api, asked } = answering([
      () => {
        throw new Error('connection refused');
      },
      ok(jobList(succeeded('2026-12-28T03:31:00Z'))),
    ]);
    const published: unknown[] = [];
    watchBackups(clock, { kube: async () => api, publish: (o) => published.push(o) });
    await vi.waitFor(() => expect(asked()).toBe(1));
    await new Promise((resolve) => setImmediate(resolve));
    clock.advance(BACKUP_READ_EVERY_MS);
    await vi.waitFor(() => expect(published).toHaveLength(1));
  });
});

describe('the backup shelf behind AGENT_HQ_LIVE and BACKUP_JOBS', () => {
  const home = HomeId.parse('live-backups-test');
  const alice = { 'x-authentik-username': 'alice' };
  const night = '2026-12-28T03:31:00Z';
  const probeFetch: typeof fetch = async () => new Response('ok');
  const reading =
    (body: unknown): (() => Promise<KubeApi>) =>
    async () => ({
      namespace: NAMESPACE,
      get: async () => ({ status: 200, body: JSON.stringify(body) }),
    });
  const apps: Awaited<ReturnType<typeof createTestApp>>[] = [];
  const start = async (env: NodeJS.ProcessEnv, kube: () => Promise<KubeApi>) => {
    const clock = manualClock();
    clock.advance(Date.parse('2026-12-28T09:00:00Z'));
    const ctx = await createTestApp(
      { AGENT_HQ_LIVE: 'true', ENVIRONMENT_NAME: 'staging', ...env },
      { liveClock: clock, probeFetch, kube },
    );
    apps.push(ctx);
    await purgeHome(ctx.database.db, home);
    await homeStore(ctx.database.db).insert({ ...(await readHomeFile(mockHomeFile)), id: home });
    const shelf = async () =>
      (
        LiveSnapshot.parse(
          (await injector(ctx)('GET', `/api/homes/${home}/live`, undefined, alice)).json(),
        ).status ?? []
      ).filter(({ statusId }) => boxes.includes(statusId));
    return { clock, shelf };
  };

  afterAll(async () => {
    for (const { app } of apps) await app.close();
  });

  it("shows last night's result on every box, grey 26 h after the night", async () => {
    const { clock, shelf } = await start(
      { BACKUP_JOBS: 'true' },
      reading(jobList(succeeded(night))),
    );
    await vi.waitFor(async () => expect(await shelf()).toHaveLength(boxes.length));
    const lit = await shelf();
    expect(
      lit.every(
        ({ state, observedAt }) => state === 'ok' && observedAt === '2026-12-28T03:31:00.000Z',
      ),
    ).toBe(true);
    expect(privateLeak(lit)).toBeUndefined();
    clock.advance(Date.parse('2026-12-29T05:31:00Z') - clock.now());
    await vi.waitFor(async () =>
      expect((await shelf()).every(({ state }) => state === 'unknown')).toBe(true),
    );
  });

  it('stays grey and keeps answering when the Jobs cannot be read', async () => {
    const { shelf } = await start({ BACKUP_JOBS: 'true' }, async () => {
      throw new Error('not in a cluster');
    });
    expect(await shelf()).toEqual([]);
  });

  it('reads no Jobs without BACKUP_JOBS, nor with it while AGENT_HQ_LIVE is off', async () => {
    const asked = vi.fn(reading(jobList(succeeded(night))));
    const without = await start({}, asked);
    const off = await start({ AGENT_HQ_LIVE: 'false', BACKUP_JOBS: 'true' }, asked);
    expect(await without.shelf()).toEqual([]);
    expect(await off.shelf()).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
  });
});
