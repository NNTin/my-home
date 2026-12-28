import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ActivitySpot } from '@my-home/shared/activity-spots';
import {
  type AgentSlot,
  LiveLeaseRequest,
  type LivePublish,
  LivePublish as LivePublishSchema,
  privateLeak,
} from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { agentPublisher } from '../commands/agent-publisher';
import { connector } from '../commands/context';
import type { Tool } from '../client/tool';
import { execute } from '../exit';
import { BOT, captureIo, clientDeps, fakeFetch, siteToken } from '../testing';
import { activityOf, assignSlots } from './activity';
import { AgentLease, type LiveWriter, type Shown } from './lease';
import { plan } from './plan';
import { heavySessions, type Observed, readSessions, reviewRunning } from './sessions';

const session = (overrides: Partial<Observed> = {}): Observed => ({
  id: 'my-home-7',
  role: 'worker',
  status: 'working',
  activity: 'active',
  terminated: false,
  ciPending: false,
  reviewed: false,
  heavy: false,
  idleMs: null,
  ...overrides,
});

describe('the mapping of a session to an activity (agent-hq-live.md § 1)', () => {
  it.each<[string, Partial<Observed>, string | null]>([
    ['a worker working codes', {}, 'code'],
    ['a worker whose pull request is reviewed reads', { activity: 'idle', reviewed: true }, 'read'],
    ['the orchestrator working meets', { role: 'orchestrator' }, 'meet'],
    [
      'a worker waiting on its CI monitors',
      { status: 'pr_open', activity: 'idle', ciPending: true },
      'monitor',
    ],
    ['a heavy job builds', { heavy: true }, 'build'],
    ['needs input waits', { status: 'needs_input', activity: 'idle' }, 'wait'],
    ['stuck waits', { status: 'stuck' }, 'wait'],
    ['an agent waiting for an answer waits', { activity: 'waiting_input' }, 'wait'],
    ['an idle worker lounges', { status: 'idle', activity: 'idle' }, 'idle'],
    ['an idle orchestrator lounges', { role: 'orchestrator', activity: 'idle' }, 'idle'],
    [
      'an approved pull request with no CI running lounges',
      { status: 'mergeable', activity: 'idle' },
      'idle',
    ],
    [
      'a worker idle for 30 s still codes',
      { status: 'idle', activity: 'idle', idleMs: 30_000 },
      'code',
    ],
    [
      'the orchestrator idle for 30 s still meets',
      { role: 'orchestrator', activity: 'idle', idleMs: 30_000 },
      'meet',
    ],
    [
      'a worker idle for a minute lounges',
      { status: 'idle', activity: 'idle', idleMs: 60_000 },
      'idle',
    ],
    [
      'a worker just idle on its CI codes for a minute',
      { status: 'pr_open', activity: 'idle', idleMs: 5_000, ciPending: true },
      'code',
    ],
    [
      'a worker idle for a minute on its CI monitors',
      { status: 'pr_open', activity: 'idle', idleMs: 61_000, ciPending: true },
      'monitor',
    ],
    ['done leaves', { status: 'done', activity: 'idle' }, null],
    ['merged leaves', { status: 'merged', activity: 'idle' }, null],
    ['an exited agent leaves', { activity: 'exited' }, null],
    ['a terminated session leaves', { terminated: true }, null],
  ])('%s', (_, overrides, activity) => {
    expect(activityOf(session(overrides))).toBe(activity);
  });

  it('takes waiting before a heavy job, a heavy job before working, working before CI', () => {
    expect(activityOf(session({ status: 'stuck', heavy: true }))).toBe('wait');
    expect(activityOf(session({ heavy: true, ciPending: true }))).toBe('build');
    expect(activityOf(session({ ciPending: true, reviewed: true }))).toBe('code');
    expect(activityOf(session({ activity: 'idle', ciPending: true, reviewed: true }))).toBe('read');
  });

  it('reads a review as running only while its last run is', () => {
    const of = (...statuses: string[]) =>
      reviewRunning({ reviews: statuses.map((status) => ({ latestRun: { status } })) });
    expect(of('completed', 'running')).toBe(true);
    expect(of('queued')).toBe(true);
    expect(of('completed', 'failed')).toBe(false);
    expect(reviewRunning({ reviews: [{ latestRun: null }] })).toBe(false);
    expect(reviewRunning({})).toBe(false);
  });
});

describe('reading the sessions', () => {
  it('says how long a session has been idle, from its last activity', async () => {
    const tool: Tool = async (_, __, out) => {
      out.stdout.write(
        JSON.stringify({
          data: [
            {
              id: 'my-home-3',
              projectId: 'my-home',
              role: 'worker',
              status: 'idle',
              activity: 'idle',
              isTerminated: false,
              lastActivityAt: '2026-12-28T12:00:00Z',
            },
            {
              id: 'my-home-4',
              projectId: 'my-home',
              role: 'worker',
              status: 'idle',
              activity: 'idle',
              isTerminated: false,
            },
            {
              id: 'other-1',
              projectId: 'other',
              role: 'worker',
              status: 'working',
              activity: 'active',
              isTerminated: false,
            },
          ],
        }),
      );
      return { code: 0 };
    };
    const now = () => Date.parse('2026-12-28T12:00:30Z');
    const read = await readSessions({ tool, heavy: () => new Set(), now }, 'my-home');
    expect(read.map(({ id, idleMs }) => [id, idleMs])).toEqual([
      ['my-home-3', 30_000],
      ['my-home-4', null],
    ]);
  });
});

describe('the slots', () => {
  const slots = (pairs: [string, number][]) => new Map(pairs);

  it('gives a new session the lowest free slot and keeps the others', () => {
    const first = assignSlots(new Map(), ['a', 'b', 'c']);
    expect([...first]).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
    const next = assignSlots(
      slots([
        ['a', 1],
        ['c', 3],
      ]),
      ['c', 'a', 'd'],
    );
    expect([...next].sort()).toEqual([
      ['a', 1],
      ['c', 3],
      ['d', 2],
    ]);
  });

  it("frees an ended session's slot for the next round, not this one", () => {
    const before = slots([
      ['a', 1],
      ['b', 2],
    ]);
    const now = assignSlots(before, ['b', 'new']);
    expect(now.get('new')).toBe(3);
    expect(now.has('a')).toBe(false);
    expect(assignSlots(now, ['b', 'new', 'later']).get('later')).toBe(1);
  });

  it('holds at most eight agents', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `s${i}`);
    const taken = assignSlots(new Map(), ids);
    expect(taken.size).toBe(8);
    expect([...taken.values()].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(taken.has('s8')).toBe(false);
  });
});

const spot = (
  id: string,
  activity: ActivitySpot['activity'],
  roomId: string,
  x = 0,
  capacity = 1,
): ActivitySpot =>
  ActivitySpot.parse({
    id,
    levelId: 'ground-floor',
    elevation: 0,
    roomId,
    at: { x, z: 1 },
    yaw: 0.5,
    posture: 'sit',
    activity,
    capacity,
  });

const SPOTS: ActivitySpot[] = [
  spot('office-desk-1', 'code', 'office', 1),
  spot('office-desk-2', 'code', 'office', 2),
  spot('meeting-chair-1', 'meet', 'meeting', 3),
  spot('ops-console-1', 'monitor', 'operations', 4),
  spot('reception-wait', 'wait', 'reception', 5, 4),
  spot('lounge-sofa-1', 'idle', 'lounge', 6),
  spot('lounge-sofa-2', 'idle', 'lounge', 7),
];

describe('a round', () => {
  it('puts each session at a spot of its activity and keeps a worker at its desk', () => {
    const first = plan(
      [session({ id: 'o', role: 'orchestrator' }), session({ id: 'w1' }), session({ id: 'w2' })],
      SPOTS,
    );
    expect([...first.shown.values()].map(({ agent }) => agent)).toEqual([
      { slot: 1, role: 'orchestrator', activity: 'meet', spotId: 'meeting-chair-1' },
      { slot: 2, role: 'worker', activity: 'code', spotId: 'office-desk-1' },
      { slot: 3, role: 'worker', activity: 'code', spotId: 'office-desk-2' },
    ]);
    expect(first.shown.get(2)?.pose).toEqual({
      position: { x: 1, y: 0, z: 1 },
      yaw: 0.5,
      levelId: 'ground-floor',
    });
    const next = plan(
      [session({ id: 'o', role: 'orchestrator' }), session({ id: 'w2' })],
      SPOTS,
      first,
    );
    expect(next.shown.get(3)?.agent.spotId).toBe('office-desk-2');
    expect(next.shown.has(2)).toBe(false);
  });

  it('queues agents who share a spot behind each other, the lowest slot in front', () => {
    const waiting = (id: string) =>
      session({ id, status: 'needs_input', activity: 'waiting_input' });
    const idle = (id: string) => session({ id, status: 'idle', activity: 'idle' });
    const round = plan(
      [waiting('a'), waiting('b'), idle('c'), idle('d'), idle('e'), waiting('f')],
      SPOTS,
    );
    [1, 2, 5, 6].forEach((slot, index) => {
      const shown = round.shown.get(slot);
      expect(shown?.agent.spotId).toBe('reception-wait');
      expect(shown?.pose.position.x).toBeCloseTo(5 + Math.sin(0.5) * 0.6 * index, 6);
      expect(shown?.pose.position.z).toBeCloseTo(1 + Math.cos(0.5) * 0.6 * index, 6);
    });
    expect([3, 4].map((slot) => round.shown.get(slot)?.agent.spotId)).toEqual([
      'lounge-sofa-1',
      'lounge-sofa-2',
    ]);
  });

  it('does not hand a new session in a freed slot the spot of the one before', () => {
    const first = plan([session({ id: 'a', status: 'idle', activity: 'idle' })], SPOTS);
    const gone = plan([], SPOTS, first);
    const again = plan([session({ id: 'b', status: 'idle', activity: 'idle' })], SPOTS, gone);
    expect(again.slots.get('b')).toBe(1);
    expect(again.shown.get(1)?.agent.spotId).toBe('lounge-sofa-1');
  });
});

interface Call {
  readonly kind: 'lease' | 'publish' | 'release';
  readonly body?: unknown;
  readonly leaseId?: string;
}

function fakeWriter(answers: { expired?: () => boolean } = {}) {
  const calls: Call[] = [];
  let leases = 0;
  const writer: LiveWriter = {
    async lease(body) {
      LiveLeaseRequest.parse(body);
      calls.push({ kind: 'lease', body });
      leases += 1;
      return {
        leaseId: `lease-000${leases}`,
        secret: 'secret-0123456789abcdef',
        entityIds: body.entities.map((_, i) => `entity-${leases}-${i + 1}`),
        keepaliveMs: 1000,
        expiryMs: 5000,
        updatesPerSecond: 10,
      };
    },
    async publish(leaseId, _secret, body) {
      LivePublishSchema.parse(body);
      calls.push({ kind: 'publish', body, leaseId });
      if (answers.expired?.())
        return { outcome: 'expired', accepted: false, seq: -1, expired: true };
      return { outcome: 'accepted', accepted: true, seq: body.seq };
    },
    async release(leaseId) {
      calls.push({ kind: 'release', leaseId });
    },
  };
  return { writer, calls };
}

const shown = (
  slot: AgentSlot,
  spotId: string,
  activity: Shown['agent']['activity'] = 'code',
): Shown => ({
  agent: { slot, role: 'worker', activity, spotId },
  pose: { position: { x: slot, y: 0, z: 0 }, yaw: 0, levelId: 'ground-floor' },
});

describe('the lease of eight slots', () => {
  it('takes one lease with eight pose-less agents, poses a slot, hides it and poses it again', async () => {
    let t = 0;
    const { writer, calls } = fakeWriter();
    const lease = new AgentLease(writer, () => t);
    expect(await lease.sync()).toBe('leased');
    const [taken] = calls;
    expect(taken?.body).toEqual({
      entities: Array.from({ length: 8 }, () => ({ category: 'agent', source: 'agent-activity' })),
    });

    lease.show(new Map([[2, shown(2, 'office-desk-1')]]));
    t = 1000;
    expect(await lease.sync()).toBe('changed');
    expect(calls.at(-1)?.body).toEqual({
      seq: 0,
      poses: [{ entityId: 'entity-1-2', ...shown(2, 'office-desk-1') }],
    });

    t = 2000;
    expect(await lease.sync()).toBe('keepalive');
    expect(calls.at(-1)?.body).toEqual({ seq: 1, poses: [] });

    lease.show(new Map());
    t = 3000;
    await lease.sync();
    expect(calls.at(-1)?.body).toEqual({ seq: 2, poses: [], hide: ['entity-1-2'] });

    lease.show(new Map([[2, shown(2, 'lounge-sofa-1', 'idle')]]));
    t = 4000;
    await lease.sync();
    expect((calls.at(-1)?.body as LivePublish).poses.map(({ entityId }) => entityId)).toEqual([
      'entity-1-2',
    ]);
    expect(calls.filter(({ kind }) => kind === 'lease')).toHaveLength(1);

    await lease.stop();
    expect(calls.at(-1)).toEqual({ kind: 'release', leaseId: 'lease-0001' });
  });

  it('takes the lease again with what is shown when the api answers expired', async () => {
    let expired = false;
    const { writer, calls } = fakeWriter({ expired: () => expired });
    const lease = new AgentLease(writer, () => 0);
    lease.show(new Map([[1, shown(1, 'office-desk-1')]]));
    await lease.sync();
    expired = true;
    expect(await lease.sync()).toBe('leased');
    const second = calls.at(-1);
    expect(second?.kind).toBe('lease');
    const entities = (second?.body as LiveLeaseRequest).entities;
    expect(entities[0]).toEqual({
      category: 'agent',
      source: 'agent-activity',
      ...shown(1, 'office-desk-1'),
    });
    expect(entities.slice(1).every((entity) => !('pose' in entity))).toBe(true);
  });

  it('releases a lease it has not renewed for the expiry and takes a new one without writing to it', async () => {
    let t = 0;
    const { writer, calls } = fakeWriter();
    const lease = new AgentLease(writer, () => t);
    await lease.sync();
    t = 5000;
    expect(await lease.sync()).toBe('leased');
    expect(calls.map(({ kind }) => kind)).toEqual(['lease', 'release', 'lease']);
    expect(lease.leaseId).toBe('lease-0002');
  });

  it('writes a change again after a write that failed', async () => {
    let fail = false;
    const { writer, calls } = fakeWriter();
    const failing: LiveWriter = {
      ...writer,
      publish: async (...args) => {
        if (fail) throw new Error('network');
        return writer.publish(...args);
      },
    };
    const lease = new AgentLease(failing, () => 0);
    await lease.sync();
    lease.show(new Map([[1, shown(1, 'office-desk-1')]]));
    fail = true;
    await expect(lease.sync()).rejects.toThrow('network');
    fail = false;
    expect(await lease.sync()).toBe('changed');
    expect((calls.at(-1)?.body as LivePublish).poses).toHaveLength(1);
  });
});

describe('the heavy-job slot', () => {
  it('names the sessions whose processes hold ao-heavy, from their environment', () => {
    const proc = mkdtempSync(path.join(tmpdir(), 'proc-'));
    const env = (pid: string, ...vars: string[]) => {
      mkdirSync(path.join(proc, pid));
      writeFileSync(path.join(proc, pid, 'environ'), `${vars.join('\0')}\0`);
    };
    env('10', 'PATH=/bin', 'AO_SESSION_ID=my-home-3', 'AO_HEAVY_ACTIVE=1');
    env('11', 'AO_SESSION_ID=my-home-4');
    env('12', 'AO_HEAVY_ACTIVE=1');
    mkdirSync(path.join(proc, 'self'));
    expect([...heavySessions(proc)]).toEqual(['my-home-3']);
    expect(heavySessions(path.join(proc, 'none')).size).toBe(0);
  });
});

const PRIVATE = [
  'Implement the secret plan',
  'orchestrator/my-home-7/agent-publisher',
  'https://github.com/NNTin/my-home/pull/77',
  'my-home-7',
  'my-home-1',
];

const aoSessions = (data: unknown[]) => JSON.stringify({ data, meta: {} });
const aoSession = (
  id: string,
  role: string,
  status: string,
  activity: string,
  prs: unknown[] = [],
) => ({
  id,
  projectId: 'my-home',
  url: 'https://example.invalid',
  role,
  status,
  activity,
  displayName: PRIVATE[0],
  branch: PRIVATE[1],
  prs,
  isTerminated: false,
});

describe('agent-publisher.sh', () => {
  it('publishes the sessions with only a slot, a role, an activity and a pose, and deletes the lease on stop', async () => {
    const writes: { method: string; url: string; body: unknown; lease: string | null }[] = [];
    const fake = fakeFetch((url, init) => {
      if (url.startsWith('https://api.github.com/user')) return BOT;
      if (url.endsWith('/agent-auth/token')) return siteToken();
      if (url.endsWith('/api/homes/home-1/agent-spots'))
        return { status: 200, body: { spots: SPOTS, agents: [] } };
      const method = init?.method ?? 'GET';
      const lease = new Headers(init?.headers).get('x-live-lease');
      if (url.endsWith('/api/homes/home-1/live/leases') && method === 'POST') {
        writes.push({ method, url, body: JSON.parse(String(init?.body)), lease });
        return {
          status: 201,
          body: {
            leaseId: 'lease-0001',
            secret: 'secret-0123456789abcdef',
            entityIds: Array.from({ length: 8 }, (_, i) => `entity-${i + 1}`),
            keepaliveMs: 1000,
            expiryMs: 5000,
            updatesPerSecond: 10,
          },
        };
      }
      if (url.endsWith('/api/homes/home-1/live/leases/lease-0001')) {
        writes.push({
          method,
          url,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
          lease,
        });
        if (method === 'DELETE') return { status: 204 };
        const { seq } = LivePublishSchema.parse(JSON.parse(String(init?.body)));
        return { status: 200, body: { outcome: 'accepted', accepted: true, seq } };
      }
      throw new Error(`unexpected request ${method} ${url}`);
    });

    let round = 0;
    const rounds = [
      aoSessions([
        aoSession('my-home-1', 'orchestrator', 'working', 'active'),
        aoSession('my-home-7', 'worker', 'pr_open', 'idle', [
          { number: 77, ci: 'pending', review: 'none', threads: 0 },
        ]),
      ]),
      aoSessions([
        aoSession('my-home-1', 'orchestrator', 'working', 'active'),
        aoSession('my-home-7', 'worker', 'merged', 'idle'),
      ]),
    ];
    const aoArgs: string[][] = [];
    const tool: Tool = async (command, args, out) => {
      expect(command).toBe('ao');
      aoArgs.push([...args]);
      if (args[0] === 'review')
        out.stdout.write(
          JSON.stringify({
            reviews: [{ prUrl: PRIVATE[2], title: PRIVATE[0], latestRun: { status: 'completed' } }],
          }),
        );
      else out.stdout.write(rounds[Math.min(round++, rounds.length - 1)] ?? '');
      return { code: 0 };
    };

    let t = Date.parse('2026-12-28T12:00:00Z');
    let stop = () => {};
    let ticks = 0;
    const io = captureIo();
    const code = await execute(
      agentPublisher({
        connect: connector(() => clientDeps(fake.fetch)),
        tool,
        heavy: () => new Set(),
        sleep: async (ms) => {
          t += ms;
          ticks += 1;
          if (ticks === 8) stop();
        },
        now: () => t,
        onStop: (then) => {
          stop = then;
        },
      }),
      ['staging', '--home', 'home-1'],
      io,
    );
    expect(code, io.errors()).toBe(0);
    expect(aoArgs[0]).toEqual(['session', 'ls', '--all', '--project', 'my-home', '--json']);
    expect(aoArgs[1]).toEqual(['review', 'ls', 'my-home-7', '--json']);

    const [taken, ...rest] = writes;
    expect(taken?.method).toBe('POST');
    expect(taken?.lease).toBeNull();
    const entities = LiveLeaseRequest.parse(taken?.body).entities;
    expect(entities).toHaveLength(8);
    expect(entities.slice(0, 2).map((entity) => entity.agent)).toEqual([
      { slot: 1, role: 'orchestrator', activity: 'meet', spotId: 'meeting-chair-1' },
      { slot: 2, role: 'worker', activity: 'monitor', spotId: 'ops-console-1' },
    ]);
    const puts = rest
      .filter(({ method }) => method === 'PUT')
      .map(({ body }) => body as LivePublish);
    expect(puts.some(({ hide }) => hide?.includes('entity-2'))).toBe(true);
    expect(rest.at(-1)?.method).toBe('DELETE');
    expect(rest.every(({ lease }) => lease === 'secret-0123456789abcdef')).toBe(true);

    for (const { body } of writes) {
      if (body === undefined) continue;
      expect(privateLeak(body)).toBeUndefined();
      const text = JSON.stringify(body);
      for (const secret of PRIVATE) expect(text).not.toContain(secret);
    }
    for (const entity of entities) {
      expect(Object.keys(entity).sort()).toEqual(
        entity.agent ? ['agent', 'category', 'pose', 'source'] : ['category', 'source'],
      );
      if (entity.agent)
        expect(Object.keys(entity.agent).sort()).toEqual(['activity', 'role', 'slot', 'spotId']);
      if (entity.pose)
        expect(Object.keys(entity.pose).sort()).toEqual(['levelId', 'position', 'yaw']);
    }
    for (const put of puts) {
      expect(Object.keys(put).every((key) => ['seq', 'poses', 'hide'].includes(key))).toBe(true);
      for (const pose of put.poses)
        expect(Object.keys(pose).sort()).toEqual(['agent', 'entityId', 'pose']);
    }
    const said = `${io.output()}${io.errors()}`;
    for (const secret of PRIVATE.slice(0, 3)) expect(said).not.toContain(secret);
    expect(io.output()).toContain(
      '1 orchestrator meet meeting-chair-1, 2 worker monitor ops-console-1',
    );
  });

  it('keeps the lease alive while a reading of the sessions takes longer than the expiry', async () => {
    const methods: string[] = [];
    const fake = fakeFetch((url, init) => {
      if (url.startsWith('https://api.github.com/user')) return BOT;
      if (url.endsWith('/agent-auth/token')) return siteToken();
      if (url.endsWith('/agent-spots')) return { status: 200, body: { spots: SPOTS, agents: [] } };
      const method = init?.method ?? 'GET';
      methods.push(method);
      if (method === 'POST')
        return {
          status: 201,
          body: {
            leaseId: 'lease-0001',
            secret: 'secret-0123456789abcdef',
            entityIds: Array.from({ length: 8 }, (_, i) => `entity-${i + 1}`),
            keepaliveMs: 1000,
            expiryMs: 5000,
            updatesPerSecond: 10,
          },
        };
      if (method === 'DELETE') return { status: 204 };
      const { seq } = LivePublishSchema.parse(JSON.parse(String(init?.body)));
      return { status: 200, body: { outcome: 'accepted', accepted: true, seq } };
    });
    let readings = 0;
    let release = () => {};
    const tool: Tool = async (_, __, out) => {
      readings += 1;
      if (readings === 2) await new Promise<void>((resolve) => (release = resolve));
      out.stdout.write(aoSessions([aoSession('my-home-9', 'worker', 'working', 'active')]));
      return { code: 0 };
    };
    let t = 0;
    let ticks = 0;
    let stop = () => {};
    const io = captureIo();
    const code = await execute(
      agentPublisher({
        connect: connector(() => clientDeps(fake.fetch)),
        tool,
        heavy: () => new Set(),
        sleep: async (ms) => {
          t += ms;
          ticks += 1;
          if (ticks === 12) release();
          if (ticks === 16) stop();
        },
        now: () => t,
        onStop: (then) => {
          stop = then;
        },
      }),
      ['staging', '--home', 'home-1'],
      io,
    );
    expect(code, io.errors()).toBe(0);
    expect(methods.filter((method) => method === 'POST')).toHaveLength(1);
    expect(methods.filter((method) => method === 'PUT').length).toBeGreaterThanOrEqual(15);
    expect(methods.at(-1)).toBe('DELETE');
    expect(readings).toBeGreaterThanOrEqual(3);
  });

  it('prints one round with --dry-run and writes nothing', async () => {
    const fake = fakeFetch((url, init) => {
      if (url.startsWith('https://api.github.com/user')) return BOT;
      if (url.endsWith('/agent-auth/token')) return siteToken();
      if (url.endsWith('/agent-spots')) return { status: 200, body: { spots: SPOTS, agents: [] } };
      throw new Error(`unexpected request ${init?.method ?? 'GET'} ${url}`);
    });
    const tool: Tool = async (_, __, out) => {
      out.stdout.write(aoSessions([aoSession('my-home-9', 'worker', 'needs_input', 'idle')]));
      return { code: 0 };
    };
    const io = captureIo();
    const code = await execute(
      agentPublisher({
        connect: connector(() => clientDeps(fake.fetch)),
        tool,
        heavy: () => new Set(['my-home-9']),
        sleep: async () => {},
        now: () => 0,
        onStop: () => {},
      }),
      ['staging', '--dry-run', '--home', 'home-1'],
      io,
    );
    expect(code, io.errors()).toBe(0);
    expect(io.output()).toContain('1 worker wait reception-wait');
  });

  it('refuses production', async () => {
    const io = captureIo();
    expect(await execute(agentPublisher(), ['production', '--dry-run'], io)).toBe(2);
  });
});
