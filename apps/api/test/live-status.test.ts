import { HomeId } from '@my-home/shared';
import {
  LIVE_STATUS,
  LiveMessage,
  derivedServices,
  privateLeak,
  probedService,
  serviceStatus,
  type LiveStatusState,
  type ProbedServiceStatus,
} from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { liveFeed } from '../src/live/feed';
import { probeEvery } from '../src/live/probe';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const B = HomeId.parse('home-b');
const UNIT = 'first-floor-server-rack-1/unit-2';
const probed = (name: Parameters<typeof probedService>[0]): ProbedServiceStatus => {
  const service = probedService(name);
  if (!service) throw new Error(`no ${name} in the mapping`);
  return service;
};
const database = { ...probed('database'), statusIds: [UNIT] };
const masks = probed('masks');
const OVERVIEW = 'first-floor-screen-wall-2/screen-1-1';
const STAGING = 'first-floor-screen-wall-1/screen-1-2';
const iso = (ms: number) => new Date(ms).toISOString();

function setUp() {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const heard: LiveMessage[] = [];
  const other: LiveMessage[] = [];
  feed.watch(A, (message) => heard.push(message));
  feed.watch(B, (message) => other.push(message));
  return { clock, feed, heard, other };
}

describe('the service status in the live feed', () => {
  it('tells every home of a change, and only of a change', () => {
    const { clock, feed, heard, other } = setUp();
    feed.observeStatus(database, 'ok');
    const ok = { statusId: UNIT, state: 'ok', observedAt: iso(0) };
    expect(heard.at(-1)).toEqual({ type: 'status', status: [ok] });
    expect(other.at(-1)).toEqual({ type: 'status', status: [ok] });
    clock.advance(LIVE_STATUS.probeEveryMs);
    feed.observeStatus(database, 'ok');
    expect(heard.filter(({ type }) => type === 'status')).toHaveLength(1);
    expect(feed.whole(A).status).toEqual([{ ...ok, observedAt: iso(15_000) }]);
    feed.observeStatus(database, 'degraded');
    expect(heard.at(-1)).toEqual({
      type: 'status',
      status: [{ statusId: UNIT, state: 'degraded', observedAt: iso(15_000) }],
    });
  });

  it('turns unknown once the last observation is older than the service window, keeping its time', () => {
    const { clock, feed, heard } = setUp();
    feed.observeStatus(database, 'ok');
    clock.advance(30_000);
    feed.observeStatus(database, 'ok');
    clock.advance(database.staleAfterMs - 1);
    expect(feed.status()).toEqual([{ statusId: UNIT, state: 'ok', observedAt: iso(30_000) }]);
    clock.advance(1);
    const unknown = { statusId: UNIT, state: 'unknown', observedAt: iso(30_000) };
    expect(heard.at(-1)).toEqual({ type: 'status', status: [unknown] });
    expect(feed.whole(A)).toEqual({ entities: [], status: [unknown] });
    clock.advance(3600_000);
    expect(heard.filter(({ type }) => type === 'status')).toHaveLength(2);
    feed.observeStatus(database, 'ok');
    expect(heard.at(-1)).toMatchObject({ type: 'status', status: [{ state: 'ok' }] });
  });

  it('gives a late viewer the status in its snapshot, and leaves it out before any', () => {
    const { feed } = setUp();
    expect(feed.whole(A)).toEqual({ entities: [] });
    feed.observeStatus(database, 'down');
    const late: LiveMessage[] = [];
    feed.watch(A, (message) => late.push(message));
    expect(late).toEqual([
      {
        type: 'snapshot',
        entities: [],
        status: [{ statusId: UNIT, state: 'down', observedAt: iso(0) }],
      },
    ]);
    expect(feed.size()).toMatchObject({ status: 1 });
  });

  it('sends nothing private in a message of any type', () => {
    const { clock, feed, heard } = setUp();
    const lease = feed.lease(A, 'alice', {
      entities: [
        { category: 'person', source: 'synthetic', pose: { position: { x: 1, y: 0, z: 2 } } },
      ],
    });
    const caller = { owner: 'alice', secret: lease.secret };
    clock.advance(1000);
    feed.publish(A, lease.leaseId, caller, {
      seq: 1,
      poses: [
        {
          entityId: lease.entityIds[0] ?? '',
          pose: { position: { x: 2, y: 0, z: 2 }, levelId: 'souterrain' },
        },
      ],
    });
    feed.observeDoor(A, 'door-a', { angle: 30, confidence: 0.8 });
    feed.observeStatus(database, 'ok');
    const late: LiveMessage[] = [];
    feed.watch(A, (message) => late.push(message));
    feed.forgetDoor(A, 'door-a');
    feed.remove(A, lease.leaseId, caller);
    const all = [...heard, ...late];
    const types = LiveMessage.options.map((option) => option.shape.type.value);
    expect(new Set(all.map(({ type }) => type))).toEqual(new Set(types));
    for (const message of all) {
      expect(privateLeak(message), JSON.stringify(message)).toBeUndefined();
      for (const secret of [lease.leaseId, lease.secret, 'alice'])
        expect(JSON.stringify(message)).not.toContain(secret);
    }
  });
});

describe('the overview, derived from the probed services', () => {
  function deriving() {
    const set = setUp();
    set.feed.deriveStatus(derivedServices('staging'));
    return set;
  }
  const shown = (feed: ReturnType<typeof setUp>['feed']) =>
    Object.fromEntries(feed.status().map(({ statusId, state }) => [statusId, state]));

  it("shows the worst probed state on the overview and the environment's screen, in the same message", () => {
    const { clock, feed, heard } = deriving();
    expect(feed.status()).toEqual([]);
    feed.observeStatus(database, 'ok');
    expect(heard.at(-1)).toEqual({
      type: 'status',
      status: [
        { statusId: UNIT, state: 'ok', observedAt: iso(0) },
        { statusId: OVERVIEW, state: 'ok', observedAt: iso(0) },
        { statusId: STAGING, state: 'ok', observedAt: iso(0) },
      ],
    });
    clock.advance(1000);
    feed.observeStatus(masks, 'degraded');
    expect(shown(feed)).toMatchObject({ [OVERVIEW]: 'degraded', [STAGING]: 'degraded' });
    feed.observeStatus(masks, 'down');
    expect(shown(feed)).toMatchObject({ [UNIT]: 'ok', [OVERVIEW]: 'down', [STAGING]: 'down' });
    feed.observeStatus(masks, 'ok');
    expect(shown(feed)).toMatchObject({ [OVERVIEW]: 'ok' });
    expect(feed.status().find(({ statusId }) => statusId === OVERVIEW)?.observedAt).toBe(iso(1000));
    expect(heard.filter(({ type }) => type === 'status')).toHaveLength(4);
  });

  it('turns unknown when a service goes stale, though it never goes stale itself', () => {
    const { clock, feed } = deriving();
    feed.observeStatus(database, 'ok');
    clock.advance(30_000);
    feed.observeStatus(masks, 'ok');
    clock.advance(database.staleAfterMs - 30_000);
    expect(shown(feed)).toMatchObject({ [UNIT]: 'unknown', [OVERVIEW]: 'unknown' });
    clock.advance(3600_000);
    expect(shown(feed)).toMatchObject({ [OVERVIEW]: 'unknown', [STAGING]: 'unknown' });
    feed.observeStatus(database, 'ok');
    feed.observeStatus(masks, 'ok');
    expect(shown(feed)).toMatchObject({ [OVERVIEW]: 'ok' });
  });

  it('derives nothing until asked to', () => {
    const { feed } = setUp();
    feed.observeStatus(masks, 'down');
    expect(feed.status().map(({ statusId }) => statusId)).toEqual([
      'first-floor-server-rack-2/unit-4',
    ]);
  });
});

describe('a write of a status publisher', () => {
  const ci = serviceStatus('ci');
  const backups = serviceStatus('backups');
  if (!ci || !backups) throw new Error('no CI or backups in the mapping');
  const DAY = 24 * 3600_000;
  const every = (ids: readonly string[], state: LiveStatusState) =>
    ids.map((statusId) => ({ statusId, state }));

  it('lights each CI node with the state of its job, and tells only the changes', () => {
    const { clock, feed, heard } = setUp();
    clock.advance(DAY);
    const states = every(ci.statusIds, 'ok').map((entry, n) =>
      n === 1 ? { ...entry, state: 'down' as const } : entry,
    );
    const written = feed.publishStatus({
      service: 'ci',
      observedAt: iso(DAY - 60_000),
      status: states,
    });
    expect(written).toHaveLength(ci.statusIds.length);
    expect(written[1]).toEqual({
      statusId: 'first-floor-automation-board-1/node-2',
      state: 'down',
      observedAt: iso(DAY - 60_000),
    });
    expect(heard.at(-1)).toMatchObject({ type: 'status' });
    feed.publishStatus({ service: 'ci', observedAt: iso(DAY), status: states });
    expect(heard.filter(({ type }) => type === 'status')).toHaveLength(1);
    expect(feed.whole(A).status?.[0]?.observedAt).toBe(iso(DAY));
  });

  it('counts the window from the observation, so a backup goes grey 26 h after the night it ran', () => {
    const { clock, feed, heard } = setUp();
    clock.advance(DAY);
    const night = DAY - 6 * 3600_000;
    feed.publishStatus({
      service: 'backups',
      observedAt: iso(night),
      status: every(backups.statusIds, 'ok'),
    });
    clock.advance(backups.staleAfterMs - 6 * 3600_000 - 1);
    expect(feed.status().every(({ state }) => state === 'ok')).toBe(true);
    clock.advance(1);
    expect(heard.at(-1)).toMatchObject({ type: 'status' });
    expect(
      feed
        .status()
        .every(({ state, observedAt }) => state === 'unknown' && observedAt === iso(night)),
    ).toBe(true);
  });

  it('keeps an observation older than the window unknown, and one from the future at the time of the api', () => {
    const { clock, feed } = setUp();
    clock.advance(3 * DAY);
    const old = feed.publishStatus({
      service: 'backups',
      observedAt: iso(0),
      status: every(backups.statusIds, 'ok'),
    });
    expect(old.every(({ state }) => state === 'unknown')).toBe(true);
    const ahead = feed.publishStatus({
      service: 'backups',
      observedAt: iso(4 * DAY),
      status: every(backups.statusIds, 'down'),
    });
    expect(ahead[0]).toMatchObject({ state: 'down', observedAt: iso(3 * DAY) });
  });

  it('refuses an id of another service, one named twice, and a service left half written', () => {
    const { feed } = setUp();
    const at = iso(0);
    const write = (status: { statusId: string; state: LiveStatusState }[]) => () =>
      feed.publishStatus({ service: 'ci', observedAt: at, status });
    expect(write([...every(ci.statusIds, 'ok'), { statusId: UNIT, state: 'ok' }])).toThrow(
      /no status id of ci/,
    );
    expect(write(every(backups.statusIds, 'ok'))).toThrow(/no status id of ci/);
    const [first] = every(ci.statusIds, 'ok');
    if (!first) throw new Error('no CI node');
    expect(write([...every(ci.statusIds, 'ok'), first])).toThrow(/named twice/);
    expect(write(every(ci.statusIds.slice(1), 'ok'))).toThrow(/has no state/);
    expect(feed.status()).toEqual([]);
  });

  it('leaves the overview and the screens to the probed services', () => {
    const { clock, feed } = setUp();
    feed.deriveStatus(derivedServices('staging'));
    feed.observeStatus(database, 'ok');
    clock.advance(1000);
    feed.publishStatus({
      service: 'ci',
      observedAt: iso(1000),
      status: every(ci.statusIds, 'down'),
    });
    const states = Object.fromEntries(
      feed.status().map(({ statusId, state }) => [statusId, state]),
    );
    expect(states).toMatchObject({
      [OVERVIEW]: 'ok',
      [STAGING]: 'ok',
      [ci.statusIds[0] ?? '']: 'down',
    });
  });
});

describe('the probe', () => {
  function probing(answers: (() => Promise<void>)[], clock = manualClock()) {
    const seen: LiveStatusState[] = [];
    let n = 0;
    const stop = probeEvery(clock, {
      ping: () => (answers[n++] ?? answers.at(-1) ?? (() => Promise.resolve()))(),
      observe: (state) => seen.push(state),
    });
    return { clock, seen, stop };
  }
  const settle = async () => {
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  };
  const answer = () => Promise.resolve();
  const fail = () => Promise.reject(new Error('refused'));

  it('is ok, degraded after one failure, down after two in a row, and ok again', async () => {
    const { clock, seen, stop } = probing([answer, fail, fail, fail, answer]);
    for (let i = 0; i < 4; i++) {
      await settle();
      clock.advance(LIVE_STATUS.probeEveryMs);
    }
    await settle();
    expect(seen).toEqual(['ok', 'degraded', 'down', 'down', 'ok']);
    stop();
  });

  it('is degraded over a second, and counts no answer within the timeout as a failure', async () => {
    const clock = manualClock();
    const slow = () => {
      clock.advance(LIVE_STATUS.slowMs + 1);
      return Promise.resolve();
    };
    const never = () => new Promise<void>(() => {});
    const { seen, stop } = probing([slow, never, never], clock);
    await settle();
    expect(seen).toEqual(['degraded']);
    clock.advance(LIVE_STATUS.probeEveryMs);
    clock.advance(LIVE_STATUS.probeTimeoutMs);
    await settle();
    clock.advance(LIVE_STATUS.probeEveryMs);
    clock.advance(LIVE_STATUS.probeTimeoutMs);
    await settle();
    expect(seen).toEqual(['degraded', 'degraded', 'down']);
    stop();
  });

  it('probes no more once stopped', async () => {
    const { clock, seen, stop } = probing([answer]);
    await settle();
    stop();
    clock.advance(10 * LIVE_STATUS.probeEveryMs);
    await settle();
    expect(seen).toEqual(['ok']);
  });
});
