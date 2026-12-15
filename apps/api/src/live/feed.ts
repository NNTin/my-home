import type { HomeId } from '@my-home/shared';
import {
  LIVE_LAST_KNOWN,
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  type LiveCategory,
  type LiveEntity,
  type LiveLease,
  type LiveLeaseRequest,
  type LiveMessage,
  type LivePose,
  type LivePublish,
  type LivePublished,
  type LiveShownQuality,
  type LiveSource,
} from '@my-home/shared/live';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { refused } from '../core/errors';

export interface LiveClock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

export const systemClock: LiveClock = {
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

export type LiveViewer = (message: LiveMessage) => void;

interface Entity {
  readonly entityId: string;
  readonly category: LiveCategory;
  readonly source: LiveSource;
  leaseId: string | null;
  shown?: { pose: LivePose; quality?: LiveShownQuality; updatedAt: string };
  resting?: true;
  sentAt: number;
  pending?: () => void;
}

interface Lease {
  readonly leaseId: string;
  readonly owner: string;
  readonly secretHash: Buffer;
  readonly entityIds: Set<string>;
  seq: number;
  tokens: number;
  filledAt: number;
  expire: () => void;
}

interface HomeLive {
  readonly entities: Map<string, Entity>;
  readonly leases: Map<string, Lease>;
  readonly viewers: Set<LiveViewer>;
}

export interface LiveCaller {
  readonly owner: string;
  readonly secret: string;
}

const hash = (secret: string) => createHash('sha256').update(secret).digest();
const token = (bytes: number) => randomBytes(bytes).toString('base64url');
const MIN_GAP_MS = 1000 / LIVE_LIFECYCLE.updatesPerSecond;

const publicEntity = (entity: Entity): LiveEntity | undefined =>
  entity.shown && {
    entityId: entity.entityId,
    category: entity.category,
    source: entity.source,
    pose: entity.shown.pose,
    ...(entity.shown.quality && { quality: entity.shown.quality }),
    updatedAt: entity.shown.updatedAt,
  };

export function liveFeed(clock: LiveClock = systemClock) {
  const homes = new Map<HomeId, HomeLive>();

  const homeOf = (homeId: HomeId) => {
    let home = homes.get(homeId);
    if (!home) {
      home = { entities: new Map(), leases: new Map(), viewers: new Set() };
      homes.set(homeId, home);
    }
    return home;
  };

  const tidy = (homeId: HomeId, home: HomeLive) => {
    if (!home.leases.size && !home.viewers.size && !home.entities.size) homes.delete(homeId);
  };

  const tell = (home: HomeLive, message: LiveMessage) => {
    for (const viewer of home.viewers) viewer(message);
  };

  const send = (home: HomeLive, entity: Entity) => {
    delete entity.pending;
    entity.sentAt = clock.now();
    const shown = publicEntity(entity);
    if (shown) tell(home, { type: 'pose', entity: shown });
  };

  const show = (home: HomeLive, entity: Entity) => {
    if (entity.pending) return;
    const wait = entity.sentAt + MIN_GAP_MS - clock.now();
    if (wait <= 0) send(home, entity);
    else entity.pending = clock.after(wait, () => send(home, entity));
  };

  const forget = (home: HomeLive, entity: Entity, reason: 'removed' | 'expired' | 'replaced') => {
    entity.pending?.();
    delete entity.pending;
    const shown = entity.shown !== undefined;
    delete entity.shown;
    delete entity.resting;
    if (entity.leaseId === null) home.entities.delete(entity.entityId);
    if (shown) tell(home, { type: 'gone', entityId: entity.entityId, reason });
  };

  const resting = (home: HomeLive) =>
    [...home.entities.values()].filter((entity) => entity.resting);
  const seenAt = (entity: Entity) => Date.parse(entity.shown?.updatedAt ?? '');

  const rest = (home: HomeLive, entity: Entity) => {
    if (!entity.shown || entity.resting) return;
    entity.pending?.();
    const { confidence } = entity.shown.quality ?? {};
    const quality = {
      state: 'last-known' as const,
      ...(confidence !== undefined && { confidence }),
    };
    entity.shown = { ...entity.shown, quality };
    entity.resting = true;
    send(home, entity);
    const kept = resting(home).sort((a, b) => seenAt(a) - seenAt(b));
    for (const oldest of kept.slice(0, Math.max(0, kept.length - LIVE_LAST_KNOWN.perHome)))
      forget(home, oldest, 'expired');
  };

  const replaced = (home: HomeLive, entity: Entity, { position }: LivePose) => {
    let nearest: { entity: Entity; distance: number } | undefined;
    for (const other of resting(home)) {
      if (other === entity || !other.shown) continue;
      const at = other.shown.pose.position;
      const distance = Math.hypot(at.x - position.x, at.y - position.y, at.z - position.z);
      const seconds = (clock.now() - seenAt(other)) / 1000;
      const reach = LIVE_LAST_KNOWN.reachM + LIVE_LAST_KNOWN.reachMPerS * seconds;
      if (distance <= reach && (!nearest || distance < nearest.distance))
        nearest = { entity: other, distance };
    }
    if (nearest) forget(home, nearest.entity, 'replaced');
  };

  const drop = (home: HomeLive, entityId: string, reason: 'removed' | 'expired') => {
    const entity = home.entities.get(entityId);
    if (!entity) return;
    if (entity.leaseId !== null) home.leases.get(entity.leaseId)?.entityIds.delete(entityId);
    entity.leaseId = null;
    if (entity.category === 'pet' && entity.shown) rest(home, entity);
    else forget(home, entity, reason);
  };

  const conceal = (home: HomeLive, entityId: string) => {
    const entity = home.entities.get(entityId);
    if (!entity?.shown) return;
    if (entity.category === 'pet') rest(home, entity);
    else forget(home, entity, 'removed');
  };

  const release = (homeId: HomeId, home: HomeLive, lease: Lease, reason: 'removed' | 'expired') => {
    lease.expire();
    for (const entityId of [...lease.entityIds]) drop(home, entityId, reason);
    home.leases.delete(lease.leaseId);
    tidy(homeId, home);
  };

  const renew = (homeId: HomeId, home: HomeLive, lease: Lease) => {
    lease.expire();
    lease.expire = clock.after(LIVE_LIFECYCLE.expiryMs, () =>
      release(homeId, home, lease, 'expired'),
    );
  };

  const held = (homeId: HomeId, leaseId: string, caller: LiveCaller) => {
    const home = homes.get(homeId);
    const lease = home?.leases.get(leaseId);
    if (!home || !lease) return undefined;
    const given = hash(caller.secret);
    if (caller.owner !== lease.owner || !timingSafeEqual(given, lease.secretHash))
      throw refused('forbidden', 'This lease belongs to another publisher');
    return { home, lease };
  };

  const take = (lease: Lease) => {
    const at = clock.now();
    const rate = LIVE_LIMITS.writesPerSecond;
    lease.tokens = Math.min(rate, lease.tokens + ((at - lease.filledAt) / 1000) * rate);
    lease.filledAt = at;
    if (lease.tokens < 1) throw refused('too-many', `At most ${rate} writes a second per lease`);
    lease.tokens -= 1;
  };

  const snapshot = (homeId: HomeId): LiveEntity[] => {
    const entities = homes.get(homeId)?.entities.values() ?? [];
    return [...entities].flatMap((entity) => publicEntity(entity) ?? []);
  };

  const size = () => {
    const all = [...homes.values()];
    const count = (of: (home: HomeLive) => number) => all.reduce((n, home) => n + of(home), 0);
    return {
      homes: homes.size,
      leases: count((home) => home.leases.size),
      entities: count((home) => home.entities.size),
      viewers: count((home) => home.viewers.size),
    };
  };

  return {
    snapshot,
    size,

    lease(homeId: HomeId, owner: string, request: LiveLeaseRequest): LiveLease {
      const already = homes.get(homeId)?.entities.size ?? 0;
      if (already + request.entities.length > LIVE_LIMITS.entitiesPerHome)
        throw refused('too-many', `At most ${LIVE_LIMITS.entitiesPerHome} live entities a home`);
      const home = homeOf(homeId);
      const secret = token(24);
      const lease: Lease = {
        leaseId: token(12),
        owner,
        secretHash: hash(secret),
        entityIds: new Set(),
        seq: -1,
        tokens: LIVE_LIMITS.writesPerSecond,
        filledAt: clock.now(),
        expire: () => {},
      };
      const updatedAt = new Date(clock.now()).toISOString();
      const shown: Entity[] = [];
      for (const { category, source, pose, quality } of request.entities) {
        const entityId = token(12);
        lease.entityIds.add(entityId);
        const entity: Entity = {
          entityId,
          category,
          source,
          leaseId: lease.leaseId,
          sentAt: Number.NEGATIVE_INFINITY,
          ...(pose && { shown: { pose, ...(quality && { quality }), updatedAt } }),
        };
        if (pose && category === 'pet') replaced(home, entity, pose);
        home.entities.set(entityId, entity);
        if (pose) shown.push(entity);
      }
      home.leases.set(lease.leaseId, lease);
      renew(homeId, home, lease);
      for (const entity of shown) show(home, entity);
      return {
        leaseId: lease.leaseId,
        secret,
        entityIds: [...lease.entityIds],
        keepaliveMs: LIVE_LIFECYCLE.keepaliveMs,
        expiryMs: LIVE_LIFECYCLE.expiryMs,
        updatesPerSecond: LIVE_LIFECYCLE.updatesPerSecond,
      };
    },

    publish(
      homeId: HomeId,
      leaseId: string,
      caller: LiveCaller,
      input: LivePublish,
    ): LivePublished {
      const found = held(homeId, leaseId, caller);
      if (!found) return { outcome: 'expired', accepted: false, seq: -1, expired: true };
      const { home, lease } = found;
      take(lease);
      const named = [...input.poses.map(({ entityId }) => entityId), ...(input.hide ?? [])];
      const foreign = named.find((entityId) => !lease.entityIds.has(entityId));
      if (foreign) throw refused('forbidden', `Entity "${foreign}" is not this lease's`);
      if (input.seq <= lease.seq) return { outcome: 'stale', accepted: false, seq: lease.seq };
      lease.seq = input.seq;
      renew(homeId, home, lease);
      const updatedAt = new Date(clock.now()).toISOString();
      for (const { entityId, pose, quality } of input.poses) {
        const entity = home.entities.get(entityId);
        if (!entity) continue;
        if (entity.category === 'pet' && !entity.shown) replaced(home, entity, pose);
        delete entity.resting;
        entity.shown = { pose, ...(quality && { quality }), updatedAt };
        show(home, entity);
      }
      for (const entityId of input.hide ?? []) conceal(home, entityId);
      return { outcome: 'accepted', accepted: true, seq: lease.seq };
    },

    remove(homeId: HomeId, leaseId: string, caller: LiveCaller, entityId?: string) {
      const found = held(homeId, leaseId, caller);
      if (!found) return;
      const { home, lease } = found;
      if (entityId === undefined) return release(homeId, home, lease, 'removed');
      if (!lease.entityIds.has(entityId))
        throw refused('forbidden', `Entity "${entityId}" is not this lease's`);
      drop(home, entityId, 'removed');
      if (!lease.entityIds.size) release(homeId, home, lease, 'removed');
    },

    forget(homeId: HomeId, entityId: string): boolean {
      const home = homes.get(homeId);
      const entity = home?.entities.get(entityId);
      if (!home || !entity?.resting) return false;
      forget(home, entity, 'removed');
      tidy(homeId, home);
      return true;
    },

    watch(homeId: HomeId, viewer: LiveViewer) {
      const home = homeOf(homeId);
      home.viewers.add(viewer);
      viewer({ type: 'snapshot', entities: snapshot(homeId) });
      return () => {
        home.viewers.delete(viewer);
        tidy(homeId, home);
      };
    },
  };
}

export type LiveFeed = ReturnType<typeof liveFeed>;
