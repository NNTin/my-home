import { ApiError, HomeId } from '@my-home/shared';
import {
  LIVE_LEASE_HEADER,
  LiveLease,
  liveFrames,
  LiveSnapshot,
  LiveStatusWritten,
  serviceStatus,
  type LiveMessage,
} from '@my-home/shared/live';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { homeStore } from '../src/db/homes';
import { liveFeed } from '../src/live/feed';
import { purgeHome } from '../src/db/purge';
import { readHomeFile } from '../src/db/seed';
import { mockHomeFile } from './fixtures';
import { createTestApp, injector } from './helpers';
import { manualClock } from './live-clock';

const homeA = HomeId.parse('live-test-a');
const homeB = HomeId.parse('live-test-b');
const alice = { 'x-authentik-username': 'alice' };
const bob = { 'x-authentik-username': 'bob' };
const walker = { entities: [{ category: 'person', source: 'walk' }] };
const pose = (x: number) => ({ position: { x, y: 0, z: 0 }, yaw: 0.5, levelId: 'souterrain' });

let ctx: Awaited<ReturnType<typeof createTestApp>>;
let request: ReturnType<typeof injector>;
const clock = manualClock();

beforeAll(async () => {
  ctx = await createTestApp({}, { live: liveFeed(clock) });
  request = injector(ctx);
  const model = await readHomeFile(mockHomeFile);
  for (const id of [homeA, homeB]) {
    await purgeHome(ctx.database.db, id);
    await homeStore(ctx.database.db).insert({ ...model, id });
  }
});

afterAll(async () => {
  try {
    for (const id of [homeA, homeB]) await purgeHome(ctx.database.db, id);
  } finally {
    await ctx.app.close();
  }
});

async function lease(homeId = homeA, who = alice) {
  const answer = await request('POST', `/api/homes/${homeId}/live/leases`, walker, who);
  expect(answer.statusCode).toBe(201);
  const made = LiveLease.parse(answer.json());
  const headers = { ...who, [LIVE_LEASE_HEADER]: made.secret };
  const url = `/api/homes/${homeId}/live/leases/${made.leaseId}`;
  const publish = (seq: number, x?: number, by: Record<string, string> = headers) =>
    request(
      'PUT',
      url,
      { seq, poses: x === undefined ? [] : [{ entityId: made.entityIds[0], pose: pose(x) }] },
      by,
    );
  return { made, headers, url, publish };
}

async function stream(homeId: HomeId) {
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/api/homes/${homeId}/live/stream`,
    headers: alice,
    payloadAsStream: true,
  });
  const chunks = response.stream()[Symbol.asyncIterator]();
  let text = '';
  let rest = '';
  const messages: LiveMessage[] = [];
  const next = async (): Promise<LiveMessage> => {
    for (;;) {
      const [message] = messages.splice(0, 1);
      if (message) return message;
      const read = await chunks.next();
      if (read.done) throw new Error('the stream ended');
      const chunk = String(read.value);
      text += chunk;
      const frames = liveFrames(rest + chunk);
      for (let step = frames.next(); ; step = frames.next()) {
        if (step.done) {
          rest = step.value;
          break;
        }
        messages.push(step.value);
      }
    }
  };
  return { response, next, text: () => text, close: () => response.stream().destroy() };
}

describe('the live feed over HTTP', () => {
  it('streams a snapshot, then each write, unbuffered and without credentials', async () => {
    const { made, publish, url, headers } = await lease();
    await publish(0, 1);
    const viewer = await stream(homeA);
    expect(viewer.response.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(viewer.response.headers['x-accel-buffering']).toBe('no');
    const first = await viewer.next();
    expect(first).toMatchObject({ type: 'snapshot', entities: [{ pose: pose(1) }] });
    clock.advance(1000);
    expect((await publish(1, 2)).json()).toEqual({ outcome: 'accepted', accepted: true, seq: 1 });
    expect(await viewer.next()).toMatchObject({ type: 'pose', entity: { pose: pose(2) } });
    expect((await request('DELETE', url, undefined, headers)).statusCode).toBe(204);
    expect(await viewer.next()).toEqual({
      type: 'gone',
      entityId: made.entityIds[0],
      reason: 'removed',
    });
    for (const secret of [made.leaseId, made.secret, 'alice'])
      expect(viewer.text()).not.toContain(secret);
    viewer.close();
  });

  it('answers the same state as a snapshot for polling, per home', async () => {
    const { publish, url, headers } = await lease(homeA);
    await publish(0, 3);
    const read = async (homeId: HomeId) =>
      LiveSnapshot.parse(
        (await request('GET', `/api/homes/${homeId}/live`, undefined, alice)).json(),
      );
    expect((await read(homeA)).entities.map((e) => e.pose)).toEqual([pose(3)]);
    expect(await read(homeB)).toEqual({ entities: [] });
    const other = await stream(homeB);
    expect(await other.next()).toEqual({ type: 'snapshot', entities: [] });
    other.close();
    await request('DELETE', url, undefined, headers);
  });

  it("refuses writes from another identity or a wrong secret, and treats another home's lease as expired", async () => {
    const { made, publish, url, headers } = await lease(homeA, alice);
    expect((await publish(0, 1, { ...bob, [LIVE_LEASE_HEADER]: made.secret })).statusCode).toBe(
      403,
    );
    expect(
      (await publish(0, 1, { ...alice, [LIVE_LEASE_HEADER]: 'x'.repeat(32) })).statusCode,
    ).toBe(403);
    expect((await publish(0, 1, alice)).statusCode).toBe(400);
    const [entityId] = made.entityIds;
    const twice = await request(
      'PUT',
      url,
      { seq: 0, poses: [{ entityId, pose: pose(1) }], hide: [entityId] },
      headers,
    );
    expect(twice.statusCode).toBe(400);
    expect(ApiError.parse(twice.json()).message).toContain('both posed and hidden');
    const elsewhere = url.replace(homeA, homeB);
    const notHere = await request('PUT', elsewhere, { seq: 0, poses: [] }, headers);
    expect(notHere.json()).toEqual({ outcome: 'expired', accepted: false, seq: -1, expired: true });
    expect((await request('DELETE', elsewhere, undefined, headers)).statusCode).toBe(204);
    const foreign = await lease(homeA, bob);
    const entity = `${url}/entities/${foreign.made.entityIds[0]}`;
    expect((await request('DELETE', entity, undefined, headers)).statusCode).toBe(403);
    await request('DELETE', url, undefined, headers);
    await request('DELETE', foreign.url, undefined, foreign.headers);
  });

  it('keeps a pet at its last known place after its lease', async () => {
    const made = await request(
      'POST',
      `/api/homes/${homeB}/live/leases`,
      { entities: [{ category: 'pet', source: 'camera-track', pose: pose(2) }] },
      alice,
    );
    const { leaseId, secret, entityIds } = LiveLease.parse(made.json());
    const [entityId = ''] = entityIds;
    const released = await request(
      'DELETE',
      `/api/homes/${homeB}/live/leases/${leaseId}`,
      undefined,
      {
        ...alice,
        [LIVE_LEASE_HEADER]: secret,
      },
    );
    expect(released.statusCode).toBe(204);
    const kept = LiveSnapshot.parse(
      (await request('GET', `/api/homes/${homeB}/live`, undefined, bob)).json(),
    );
    expect(kept.entities).toEqual([
      expect.objectContaining({ entityId, category: 'pet', quality: { state: 'last-known' } }),
    ]);
    const refused = await request(
      'POST',
      `/api/homes/${homeB}/live/leases`,
      {
        entities: [
          {
            category: 'pet',
            source: 'camera-track',
            pose: pose(2),
            quality: { state: 'last-known' },
          },
        ],
      },
      alice,
    );
    expect(refused.statusCode).toBe(400);
  });

  it('refuses unknown homes, bad poses and oversized bodies', async () => {
    const unknown = await request('POST', '/api/homes/no-such-home/live/leases', walker, alice);
    expect(unknown.statusCode).toBe(404);
    const { publish, url, headers } = await lease();
    const bad = await request(
      'PUT',
      url,
      { seq: 0, poses: [{ entityId: 'entity-0001', pose: { position: { x: 0 } } }] },
      headers,
    );
    expect(bad.statusCode).toBe(400);
    const unknownSource = await request(
      'POST',
      `/api/homes/${homeA}/live/leases`,
      { entities: [{ category: 'person', source: 'satellite' }] },
      alice,
    );
    expect(unknownSource.statusCode).toBe(400);
    const huge = await request('PUT', url, { seq: 0, poses: [], pad: 'x'.repeat(5000) }, headers);
    expect(huge.statusCode).toBe(413);
    expect((await publish(0, 1)).statusCode).toBe(200);
    await request('DELETE', url, undefined, headers);
  });
});

describe('live door angles over HTTP', () => {
  const doors = `/api/homes/${homeB}/live/doors`;
  const door = 'souterrain-living-door';

  it('keeps the latest angle of a hinged door until it is forgotten, and streams each change', async () => {
    expect(
      (await request('PUT', `${doors}/${door}`, { angle: 30, confidence: 0.9 }, alice)).statusCode,
    ).toBe(404);
    const leaf = await request(
      'PUT',
      `/api/homes/${homeB}/opening-overrides/${door}`,
      { version: 0, params: { leaf: 'solid', hingeSide: 'left', swingSide: 'right' } },
      alice,
    );
    expect(leaf.statusCode).toBe(200);
    const viewer = await stream(homeB);
    const first = await viewer.next();
    expect(first.type).toBe('snapshot');
    expect('doors' in first).toBe(false);

    const opened = await request('PUT', `${doors}/${door}`, { angle: 30, confidence: 0.9 }, alice);
    expect(opened.statusCode).toBe(200);
    const observedAt = new Date(clock.now()).toISOString();
    const state = { openingId: door, angle: 30, confidence: 0.9, observedAt };
    expect(opened.json()).toEqual(state);
    expect(await viewer.next()).toEqual({ type: 'door', door: state });

    const shown = LiveSnapshot.parse(
      (await request('GET', `/api/homes/${homeB}/live`, undefined, bob)).json(),
    );
    expect(shown.doors).toEqual([state]);

    for (const [url, body, status] of [
      [`${doors}/${door}`, { angle: 91, confidence: 0.9 }, 400],
      [`${doors}/${door}`, { angle: 30 }, 400],
      [`${doors}/souterrain-kitchen-window`, { angle: 30, confidence: 0.9 }, 404],
      [`${doors}/no-such-door`, { angle: 30, confidence: 0.9 }, 404],
      [`/api/homes/${homeA}/live/doors/${door}`, { angle: 30, confidence: 0.9 }, 404],
    ] as const)
      expect((await request('PUT', url, body, alice)).statusCode, url).toBe(status);

    expect((await request('DELETE', `${doors}/${door}`, undefined, bob)).statusCode).toBe(204);
    expect(await viewer.next()).toEqual({ type: 'door-gone', openingId: door });
    expect((await request('DELETE', `${doors}/${door}`, undefined, bob)).statusCode).toBe(404);
    const after = LiveSnapshot.parse(
      (await request('GET', `/api/homes/${homeB}/live`, undefined, bob)).json(),
    );
    expect(after.doors).toBeUndefined();
    viewer.close();
  });
});

const ciNodes = serviceStatus('ci')?.statusIds ?? [];
const ciWrite = (state: string, statusIds: readonly string[] = ciNodes) => ({
  service: 'ci',
  observedAt: new Date(clock.now()).toISOString(),
  status: statusIds.map((statusId) => ({ statusId, state })),
});

describe('PUT /api/homes/:id/live/status', () => {
  const url = `/api/homes/${homeA}/live/status`;

  it("takes the states of a publisher's service and puts them in the snapshot", async () => {
    const answer = await request('PUT', url, ciWrite('down'), alice);
    expect(answer.statusCode).toBe(200);
    const written = LiveStatusWritten.parse(answer.json());
    expect(written.status.map(({ statusId }) => statusId)).toEqual(ciNodes);
    expect(written.status.every(({ state }) => state === 'down')).toBe(true);
    const snapshot = LiveSnapshot.parse(
      (await request('GET', `/api/homes/${homeA}/live`, undefined, alice)).json(),
    );
    expect(snapshot.status?.find(({ statusId }) => statusId === ciNodes[0])?.state).toBe('down');
  });

  it('refuses an unmapped id, a probed service, the backups the api reads itself and a wrong state', async () => {
    const unmapped = ciWrite('ok', [...ciNodes.slice(1), 'first-floor-automation-board-1/node-99']);
    const probed = { ...ciWrite('ok'), service: 'database' };
    const backups = {
      ...ciWrite('ok', serviceStatus('backups')?.statusIds ?? []),
      service: 'backups',
    };
    const rackUnit = ciWrite('ok', [...ciNodes, 'first-floor-server-rack-1/unit-2']);
    for (const body of [unmapped, probed, backups, rackUnit, ciWrite('red'), ciWrite('ok', [])]) {
      const answer = await request('PUT', url, body, alice);
      expect(answer.statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
  });

  it('answers 404 for a home that does not exist', async () => {
    const answer = await request(
      'PUT',
      '/api/homes/no-such-home/live/status',
      ciWrite('ok'),
      alice,
    );
    expect(answer.statusCode).toBe(404);
  });
});

describe('the live routes and the cache', () => {
  it('answer every route no-store, refusals too', async () => {
    const { made, headers, url } = await lease(homeA);
    const doorUrl = `/api/homes/${homeA}/live/doors/no-such-door`;
    const answers = await Promise.all([
      request('GET', `/api/homes/${homeA}/live`, undefined, alice),
      request('GET', `/api/homes/no-such-home/live`, undefined, alice),
      request('GET', `/api/homes/${homeA}/live`),
      request('POST', `/api/homes/${homeA}/live/leases`, walker, alice),
      request('POST', `/api/homes/${homeA}/live/leases`, { entities: [] }, alice),
      request('PUT', url, { seq: 5, poses: [] }, headers),
      request('PUT', url, { seq: 6, poses: [] }, { ...bob, [LIVE_LEASE_HEADER]: made.secret }),
      request('PUT', doorUrl, { angle: 30, confidence: 0.8 }, alice),
      request('DELETE', doorUrl, undefined, alice),
      request('DELETE', `${url}/entities/${made.entityIds[0]}`, undefined, headers),
      request('DELETE', url, undefined, headers),
      request('PUT', `/api/homes/${homeA}/live/status`, ciWrite('ok'), alice),
      request('PUT', `/api/homes/${homeA}/live/status`, { service: 'ci' }, alice),
    ]);
    for (const answer of answers)
      expect(answer.headers['cache-control'], `${answer.statusCode}`).toBe('no-store');
    const viewer = await stream(homeA);
    expect(viewer.response.headers['cache-control']).toBe('no-store');
    viewer.close();
  });
});
