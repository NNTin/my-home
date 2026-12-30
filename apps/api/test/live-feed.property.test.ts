import { HomeId } from '@my-home/shared';
import {
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  type LiveEntity,
  type LiveLease,
  type LiveMessage,
  type LivePose,
  type LivePublish,
} from '@my-home/shared/live';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../packages/shared/test-fixtures/property';
import { HttpProblem } from '../src/core/errors';
import { liveFeed, type LiveCaller } from '../src/live/feed';
import { manualClock } from './live-clock';

const HOMES = [HomeId.parse('home-a'), HomeId.parse('home-b')] as const;
const GAP = 1000 / LIVE_LIFECYCLE.updatesPerSecond;
const RATE = LIVE_LIMITS.writesPerSecond;
const STEPS = [
  1,
  GAP - 1,
  GAP,
  1000 / RATE,
  LIVE_LIFECYCLE.keepaliveMs,
  LIVE_LIFECYCLE.expiryMs - GAP,
  LIVE_LIFECYCLE.expiryMs - 1,
  LIVE_LIFECYCLE.expiryMs,
];
const FOREIGN = 'foreign-0000';

type Gone = { homeId: HomeId; entityId: string; reason: 'removed' | 'expired' };

interface ModelEntity {
  readonly homeId: HomeId;
  live: boolean;
  shown?: { x: number; updatedAt: string };
}

interface ModelLease {
  readonly homeId: HomeId;
  readonly entityIds: readonly string[];
  held: boolean;
  seq: number;
  tokens: number;
  filledAt: number;
  expiresAt: number;
}

interface Model {
  now: number;
  writes: number;
  readonly leases: ModelLease[];
  readonly entities: Map<string, ModelEntity>;
  readonly viewers: { homeId: HomeId; active: boolean }[];
}

interface Viewer {
  readonly homeId: HomeId;
  readonly stop: () => void;
  readonly heard: { at: number; message: LiveMessage }[];
  readonly seen: Map<string, LiveEntity>;
}

interface Real {
  readonly clock: ReturnType<typeof manualClock>;
  readonly feed: ReturnType<typeof liveFeed>;
  readonly leases: { made: LiveLease; caller: LiveCaller }[];
  readonly viewers: Viewer[];
}

const pose = (x: number): LivePose => ({ position: { x, y: 0, z: 0 } });
const iso = (at: number) => new Date(at).toISOString();
const indices = (mask: boolean[]) => mask.flatMap((on, i) => (on ? [i] : [])).join(',');

const attempt = <T>(run: () => T): { value: T } | { status: number } => {
  try {
    return { value: run() };
  } catch (error) {
    if (error instanceof HttpProblem) return { status: error.statusCode };
    throw error;
  }
};

const drop = (m: Model, entityId: string, reason: Gone['reason'], gones: Gone[]) => {
  const entity = m.entities.get(entityId);
  if (!entity?.live) return;
  entity.live = false;
  if (entity.shown) gones.push({ homeId: entity.homeId, entityId, reason });
  delete entity.shown;
};

const release = (m: Model, lease: ModelLease, reason: Gone['reason'], gones: Gone[]) => {
  lease.held = false;
  for (const entityId of lease.entityIds) drop(m, entityId, reason, gones);
};

const goneSince = (viewer: Viewer, from: number) =>
  viewer.heard.slice(from).flatMap(({ message }) => (message.type === 'gone' ? [message] : []));

const byId = <T extends { entityId: string }>(items: T[]) =>
  [...items].sort((a, b) => a.entityId.localeCompare(b.entityId));

function modelSnapshot(m: Model, homeId: HomeId) {
  return [...m.entities].flatMap(([entityId, entity]) =>
    entity.homeId === homeId && entity.live && entity.shown
      ? [{ entityId, x: entity.shown.x, updatedAt: entity.shown.updatedAt }]
      : [],
  );
}

function checkState(m: Model, r: Real) {
  for (const homeId of HOMES) {
    const shown = r.feed
      .snapshot(homeId)
      .map(({ entityId, pose: p, updatedAt }) => ({ entityId, x: p.position.x, updatedAt }));
    expect(byId(shown)).toEqual(byId(modelSnapshot(m, homeId)));
  }
  const held = m.leases.filter((lease) => lease.held);
  const watching = m.viewers.filter((viewer) => viewer.active);
  const homes = new Set([...held, ...watching].map(({ homeId }) => homeId));
  expect(r.feed.size()).toEqual({
    homes: homes.size,
    leases: held.length,
    entities: [...m.entities.values()].filter((entity) => entity.live).length,
    viewers: watching.length,
    doors: 0,
    status: 0,
  });
  r.viewers.forEach((viewer, index) => {
    for (const { message } of viewer.heard) {
      const named = message.type === 'snapshot' ? message.entities.map((e) => e.entityId) : [];
      if (message.type === 'pose') named.push(message.entity.entityId);
      if (message.type === 'gone') named.push(message.entityId);
      for (const entityId of named) expect(m.entities.get(entityId)?.homeId).toBe(viewer.homeId);
    }
    const sentAt = new Map<string, number>();
    for (const { at, message } of viewer.heard) {
      if (message.type !== 'pose') continue;
      const last = sentAt.get(message.entity.entityId);
      if (last !== undefined) expect(at - last, `viewer ${index}`).toBeGreaterThanOrEqual(GAP);
      sentAt.set(message.entity.entityId, at);
    }
  });
}

function checkReplay(m: Model, r: Real) {
  r.viewers.forEach((viewer, index) => {
    if (!m.viewers[index]?.active) return;
    expect(byId([...viewer.seen.values()]), `viewer ${index}`).toEqual(
      byId(r.feed.snapshot(viewer.homeId)),
    );
  });
}

function runAndCheckGones(m: Model, r: Real, run: (gones: Gone[]) => void) {
  const from = r.viewers.map((viewer) => viewer.heard.length);
  const gones: Gone[] = [];
  run(gones);
  r.viewers.forEach((viewer, index) => {
    const expected = m.viewers[index]?.active
      ? gones
          .filter(({ homeId }) => homeId === viewer.homeId)
          .map(({ entityId, reason }) => ({ type: 'gone', entityId, reason }))
      : [];
    expect(byId(goneSince(viewer, from[index] ?? 0)), `viewer ${index}`).toEqual(byId(expected));
  });
  checkState(m, r);
}

class Lease implements fc.Command<Model, Real> {
  constructor(
    readonly home: number,
    readonly count: number,
    readonly posed: boolean,
  ) {}
  check = () => true;
  run(m: Model, r: Real) {
    const homeId = HOMES[this.home] ?? HOMES[0];
    const x = ++m.writes;
    runAndCheckGones(m, r, () => {
      const entities = Array.from({ length: this.count }, () => ({
        category: 'person' as const,
        source: 'synthetic' as const,
        ...(this.posed && { pose: pose(x) }),
      }));
      const result = attempt(() => r.feed.lease(homeId, 'alice', { entities }));
      const held = [...m.entities.values()].filter((e) => e.homeId === homeId && e.live).length;
      if (held + this.count > LIVE_LIMITS.entitiesPerHome) {
        expect(result).toEqual({ status: 429 });
        return;
      }
      if (!('value' in result)) throw new Error(`a lease was refused: ${result.status}`);
      const made = result.value;
      r.leases.push({ made, caller: { owner: 'alice', secret: made.secret } });
      m.leases.push({
        homeId,
        entityIds: made.entityIds,
        held: true,
        seq: -1,
        tokens: RATE,
        filledAt: m.now,
        expiresAt: m.now + LIVE_LIFECYCLE.expiryMs,
      });
      for (const entityId of made.entityIds)
        m.entities.set(entityId, {
          homeId,
          live: true,
          ...(this.posed && { shown: { x, updatedAt: iso(m.now) } }),
        });
    });
  }
  toString = () => `lease(${this.home}, ${this.count}${this.posed ? ', posed' : ''})`;
}

type SeqKind = 'fresh' | 'stale' | 'repeat';

class Publish implements fc.Command<Model, Real> {
  constructor(
    readonly lease: number,
    readonly seqKind: SeqKind,
    readonly posing: boolean[],
    readonly hiding: boolean[],
    readonly foreign: boolean,
  ) {}
  check = (m: Readonly<Model>) => m.leases.length > 0;
  input(m: Model, lease: ModelLease, x: number): LivePublish {
    const pick = (mask: boolean[]) => lease.entityIds.filter((_, i) => mask[i] ?? false);
    const posed = pick(this.posing);
    const hidden = pick(this.hiding).filter((entityId) => !posed.includes(entityId));
    const seq = { fresh: lease.seq + 1, stale: lease.seq - 1, repeat: lease.seq }[this.seqKind];
    return {
      seq: Math.max(0, seq),
      poses: [...posed, ...(this.foreign ? [FOREIGN] : [])].map((entityId) => ({
        entityId,
        pose: pose(x),
      })),
      ...(hidden.length > 0 && { hide: hidden }),
    };
  }
  run(m: Model, r: Real) {
    const index = this.lease % m.leases.length;
    const lease = m.leases[index];
    const real = r.leases[index];
    if (!lease || !real) throw new Error('no lease');
    const x = ++m.writes;
    const input = this.input(m, lease, x);
    runAndCheckGones(m, r, (gones) => {
      const result = attempt(() =>
        r.feed.publish(lease.homeId, real.made.leaseId, real.caller, input),
      );
      expect(result).toEqual(this.expected(m, lease, input, x, gones));
    });
  }
  expected(m: Model, lease: ModelLease, input: LivePublish, x: number, gones: Gone[]) {
    if (!lease.held)
      return { value: { outcome: 'expired', accepted: false, seq: -1, expired: true } };
    lease.tokens = Math.min(RATE, lease.tokens + ((m.now - lease.filledAt) / 1000) * RATE);
    lease.filledAt = m.now;
    if (lease.tokens < 1) return { status: 429 };
    lease.tokens -= 1;
    const named = [...input.poses.map(({ entityId }) => entityId), ...(input.hide ?? [])];
    if (named.some((entityId) => !m.entities.get(entityId)?.live)) return { status: 403 };
    if (input.seq <= lease.seq)
      return { value: { outcome: 'stale', accepted: false, seq: lease.seq } };
    lease.seq = input.seq;
    lease.expiresAt = m.now + LIVE_LIFECYCLE.expiryMs;
    for (const { entityId } of input.poses) {
      const entity = m.entities.get(entityId);
      if (entity) entity.shown = { x, updatedAt: iso(m.now) };
    }
    for (const entityId of input.hide ?? []) {
      const entity = m.entities.get(entityId);
      if (entity?.shown) gones.push({ homeId: entity.homeId, entityId, reason: 'removed' });
      if (entity) delete entity.shown;
    }
    return { value: { outcome: 'accepted', accepted: true, seq: lease.seq } };
  }
  toString = () =>
    `publish(${this.lease}, ${this.seqKind}, poses [${indices(this.posing)}], hide [${indices(this.hiding)}]${this.foreign ? ', foreign' : ''})`;
}

class Remove implements fc.Command<Model, Real> {
  constructor(
    readonly lease: number,
    readonly entity: number | undefined,
  ) {}
  check = (m: Readonly<Model>) => m.leases.length > 0;
  run(m: Model, r: Real) {
    const index = this.lease % m.leases.length;
    const lease = m.leases[index];
    const real = r.leases[index];
    if (!lease || !real) throw new Error('no lease');
    const entityId =
      this.entity === undefined ? undefined : lease.entityIds[this.entity % lease.entityIds.length];
    runAndCheckGones(m, r, (gones) => {
      const result = attempt(() =>
        r.feed.remove(lease.homeId, real.made.leaseId, real.caller, entityId),
      );
      if (!lease.held) return void expect(result).toEqual({ value: undefined });
      if (entityId !== undefined && !m.entities.get(entityId)?.live)
        return void expect(result).toEqual({ status: 403 });
      expect(result).toEqual({ value: undefined });
      if (entityId === undefined) return release(m, lease, 'removed', gones);
      drop(m, entityId, 'removed', gones);
      if (!lease.entityIds.some((id) => m.entities.get(id)?.live))
        release(m, lease, 'removed', gones);
    });
  }
  toString = () => `remove(${this.lease}${this.entity === undefined ? '' : `, ${this.entity}`})`;
}

class Watch implements fc.Command<Model, Real> {
  constructor(readonly home: number) {}
  check = () => true;
  run(m: Model, r: Real) {
    const homeId = HOMES[this.home] ?? HOMES[0];
    const viewer: Viewer = { homeId, stop: () => {}, heard: [], seen: new Map() };
    const stop = r.feed.watch(homeId, (message) => {
      viewer.heard.push({ at: r.clock.now(), message });
      if (message.type === 'snapshot') {
        viewer.seen.clear();
        for (const entity of message.entities) viewer.seen.set(entity.entityId, entity);
      }
      if (message.type === 'pose') viewer.seen.set(message.entity.entityId, message.entity);
      if (message.type === 'gone') viewer.seen.delete(message.entityId);
    });
    r.viewers.push({ ...viewer, stop });
    m.viewers.push({ homeId, active: true });
    checkState(m, r);
    expect(byId([...viewer.seen.values()])).toEqual(byId(r.feed.snapshot(homeId)));
  }
  toString = () => `watch(${this.home})`;
}

class Unwatch implements fc.Command<Model, Real> {
  constructor(readonly viewer: number) {}
  check = (m: Readonly<Model>) => m.viewers.some((viewer) => viewer.active);
  run(m: Model, r: Real) {
    const active = m.viewers.flatMap((viewer, index) => (viewer.active ? [index] : []));
    const index = active[this.viewer % active.length] ?? 0;
    const viewer = m.viewers[index];
    if (viewer) viewer.active = false;
    r.viewers[index]?.stop();
    checkState(m, r);
  }
  toString = () => `unwatch(${this.viewer})`;
}

class Advance implements fc.Command<Model, Real> {
  constructor(readonly ms: number) {}
  check = () => true;
  run(m: Model, r: Real) {
    runAndCheckGones(m, r, (gones) => {
      r.clock.advance(this.ms);
      const end = m.now + this.ms;
      const due = m.leases
        .filter((lease) => lease.held && lease.expiresAt <= end)
        .sort((a, b) => a.expiresAt - b.expiresAt);
      for (const lease of due) release(m, lease, 'expired', gones);
      m.now = end;
    });
    if (this.ms >= GAP) checkReplay(m, r);
  }
  toString = () => `advance(${this.ms})`;
}

const mask = fc.array(fc.boolean(), {
  minLength: LIVE_LIMITS.entitiesPerLease,
  maxLength: LIVE_LIMITS.entitiesPerLease,
});

const lease = fc
  .tuple(fc.integer({ min: 0, max: 1 }), fc.integer({ min: 1, max: 8 }), fc.boolean())
  .map(([home, count, posed]) => new Lease(home, count, posed));
const publish = fc
  .tuple(
    fc.nat(),
    fc.constantFrom<SeqKind>('fresh', 'fresh', 'stale', 'repeat'),
    mask,
    mask,
    fc.integer({ min: 0, max: 5 }).map((n) => n === 0),
  )
  .map(([index, seq, posing, hiding, foreign]) => new Publish(index, seq, posing, hiding, foreign));
const advance = fc.constantFrom(...STEPS).map((ms) => new Advance(ms));

const commands = fc.commands(
  [
    lease,
    publish,
    publish,
    publish,
    fc
      .tuple(fc.nat(), fc.option(fc.nat(), { nil: undefined }))
      .map(([index, entity]) => new Remove(index, entity)),
    fc.integer({ min: 0, max: 1 }).map((home) => new Watch(home)),
    fc.nat().map((viewer) => new Unwatch(viewer)),
    advance,
    advance,
    advance,
  ],
  { maxCommands: 60 },
);

const none = Array.from({ length: LIVE_LIMITS.entitiesPerLease }, () => false);
const first = [true, ...none.slice(1)];
const EXAMPLES: [fc.Command<Model, Real>[]][] = [
  [
    [
      new Lease(0, 1, true),
      new Remove(0, undefined),
      new Advance(GAP),
      new Lease(0, 1, true),
      new Advance(LIVE_LIFECYCLE.expiryMs - GAP),
    ],
  ],
  [
    [
      new Watch(0),
      new Lease(0, 1, false),
      new Publish(0, 'fresh', none, none, false),
      new Advance(GAP),
      new Publish(0, 'stale', none, none, false),
      new Advance(LIVE_LIFECYCLE.expiryMs - GAP),
    ],
  ],
  [
    [
      new Watch(0),
      new Lease(0, 1, true),
      new Advance(LIVE_LIFECYCLE.expiryMs),
      new Lease(0, 1, true),
      new Publish(1, 'fresh', first, none, false),
      new Advance(GAP),
    ],
  ],
];

describe('the live feed against a model', () => {
  it('agrees with the model on every outcome, the snapshot, the size and each goodbye, and every viewer replays the snapshot', async () => {
    await fc.assert(
      fc.property(commands, (cmds) => {
        const clock = manualClock();
        const real: Real = { clock, feed: liveFeed(clock), leases: [], viewers: [] };
        const model: Model = { now: 0, writes: 0, leases: [], entities: new Map(), viewers: [] };
        fc.modelRun(() => ({ model, real }), cmds);
        clock.advance(GAP);
        checkReplay(model, real);
      }),
      { ...propertyConfig(), examples: EXAMPLES },
    );
  });
});
