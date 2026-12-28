import type { ActorId, HomeId } from '@my-home/shared';
import {
  LIVE_LAST_KNOWN,
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  type LiveCategory,
  type LiveDoor,
  type LiveDoorObservation,
  type LiveEntity,
  type LiveLease,
  type LiveLeaseRequest,
  type LiveMessage,
  type LivePose,
  type LivePublish,
  type LivePublished,
  type LiveShownQuality,
  type LiveSnapshot,
  type LiveSource,
  type LiveStatusState,
  type ServiceStatus,
} from '@my-home/shared/live';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { refused } from '../core/errors';
import { systemClock, type LiveClock } from './clock';
import { doorBook } from './doors';
import { take } from './limit';
import { statusBook } from './status';

export { systemClock, type LiveClock } from './clock';

export type LiveViewer = (message: LiveMessage) => void;

interface Shown {
  pose: LivePose;
  quality?: LiveShownQuality;
  actorId?: ActorId;
  updatedAt: string;
}

interface Entity {
  readonly entityId: string;
  readonly category: LiveCategory;
  readonly source: LiveSource;
  leaseId: string | null;
  shown?: Shown;
  resting?: true;
  behind?: true;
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
  entity.behind || !entity.shown
    ? undefined
    : {
        entityId: entity.entityId,
        category: entity.category,
        source: entity.source,
        pose: entity.shown.pose,
        ...(entity.shown.quality && { quality: entity.shown.quality }),
        ...(entity.shown.actorId !== undefined && { actorId: entity.shown.actorId }),
        updatedAt: entity.shown.updatedAt,
      };

const shownOf = (
  { pose, quality, actorId }: Omit<LivePublish['poses'][number], 'entityId'>,
  updatedAt: string,
): Shown => ({
  pose,
  ...(quality && { quality }),
  ...(actorId !== undefined && { actorId }),
  updatedAt,
});

const CLAIMS = ['tracking', 'limited', 'last-known'] as const;
const claimOf = ({ shown, behind }: Entity) =>
  CLAIMS.indexOf(shown?.quality?.state ?? 'tracking') * 2 + (behind ? 1 : 0);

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

  const tell = (home: HomeLive | undefined, message: LiveMessage) => {
    for (const viewer of home?.viewers ?? []) viewer(message);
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
    const shown = publicEntity(entity) !== undefined;
    delete entity.shown;
    delete entity.resting;
    delete entity.behind;
    if (entity.leaseId === null) home.entities.delete(entity.entityId);
    if (shown) tell(home, { type: 'gone', entityId: entity.entityId, reason });
  };

  const resting = (home: HomeLive) =>
    [...home.entities.values()].filter((entity) => entity.resting);
  const knownOf = (entity: Entity) => entity.shown?.actorId !== undefined;
  const seenAt = (entity: Entity) => Date.parse(entity.shown?.updatedAt ?? '');

  const settle = (home: HomeLive, actorId: ActorId | undefined, writing?: Entity) => {
    if (actorId === undefined) return;
    const same = [...home.entities.values()]
      .filter((entity) => entity.shown?.actorId === actorId)
      .sort((a, b) => claimOf(a) - claimOf(b) || Number(a === writing) - Number(b === writing));
    const [first, ...others] = same;
    for (const other of others) {
      if (other.resting) forget(home, other, 'replaced');
      else if (!other.behind) {
        other.pending?.();
        delete other.pending;
        other.behind = true;
        tell(home, { type: 'gone', entityId: other.entityId, reason: 'replaced' });
      }
    }
    if (!first?.behind) return;
    delete first.behind;
    if (first !== writing) show(home, first);
  };

  const leavePlace = (home: HomeLive, entity: Entity) => {
    const { category, source, shown } = entity;
    if (!shown) return;
    const entityId = token(12);
    const place: Entity = {
      entityId,
      category,
      source,
      leaseId: null,
      shown,
      resting: true,
      sentAt: Number.NEGATIVE_INFINITY,
    };
    forget(home, entity, 'replaced');
    home.entities.set(entityId, place);
    send(home, place);
  };

  const write = (home: HomeLive, entity: Entity, shown: Shown) => {
    const { actorId } = shown;
    const known = entity.shown?.actorId;
    if (entity.resting && known !== undefined && known !== actorId) leavePlace(home, entity);
    const before = entity.shown?.actorId;
    const others = [...home.entities.values()].filter((other) => other !== entity);
    const elsewhere =
      actorId !== undefined && others.some((other) => other.shown?.actorId === actorId);
    if (!entity.shown && entity.category === 'pet' && !elsewhere)
      replaced(home, entity, shown.pose);
    if (!entity.shown && elsewhere) entity.behind = true;
    delete entity.resting;
    entity.shown = shown;
    if (before !== actorId) {
      if (actorId === undefined) delete entity.behind;
      settle(home, before);
    }
    settle(home, actorId, entity);
    if (!entity.behind) show(home, entity);
  };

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
    settle(home, entity.shown.actorId);
    send(home, entity);
    const kept = resting(home).sort(
      (a, b) => Number(knownOf(a)) - Number(knownOf(b)) || seenAt(a) - seenAt(b),
    );
    for (const oldest of kept.slice(0, Math.max(0, kept.length - LIVE_LAST_KNOWN.perHome)))
      forget(home, oldest, 'expired');
  };

  const replaced = (home: HomeLive, entity: Entity, { position }: LivePose) => {
    let nearest: { entity: Entity; distance: number } | undefined;
    for (const other of resting(home)) {
      if (other === entity || !other.shown || knownOf(other)) continue;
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

  const snapshot = (homeId: HomeId): LiveEntity[] => {
    const entities = homes.get(homeId)?.entities.values() ?? [];
    return [...entities].flatMap((entity) => publicEntity(entity) ?? []);
  };

  const book = doorBook(() => clock.now());
  const status = statusBook(clock, (changed) => {
    for (const home of homes.values()) tell(home, { type: 'status', status: changed });
  });

  const whole = (homeId: HomeId): LiveSnapshot => {
    const doors = book.list(homeId);
    const shown = status.list();
    return {
      entities: snapshot(homeId),
      ...(doors.length > 0 && { doors }),
      ...(shown.length > 0 && { status: shown }),
    };
  };

  const size = () => {
    const all = [...homes.values()];
    const count = (of: (home: HomeLive) => number) => all.reduce((n, home) => n + of(home), 0);
    return {
      homes: homes.size,
      leases: count((home) => home.leases.size),
      entities: count((home) => home.entities.size),
      viewers: count((home) => home.viewers.size),
      doors: book.count(),
      status: status.count(),
    };
  };

  return {
    snapshot,
    whole,
    doors: book.list,
    status: status.list,
    size,

    observeStatus(service: ServiceStatus, state: LiveStatusState): void {
      status.observe(service, state);
    },

    stop: status.stop,

    observeDoor(homeId: HomeId, openingId: string, observed: LiveDoorObservation): LiveDoor {
      const door = book.observe(homeId, openingId, observed);
      tell(homes.get(homeId), { type: 'door', door });
      return door;
    },

    forgetDoor(homeId: HomeId, openingId: string): boolean {
      if (!book.forget(homeId, openingId)) return false;
      tell(homes.get(homeId), { type: 'door-gone', openingId });
      return true;
    },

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
      const placed: { entity: Entity; shown: Shown }[] = [];
      for (const { category, source, pose, quality, actorId } of request.entities) {
        const entityId = token(12);
        lease.entityIds.add(entityId);
        const entity: Entity = {
          entityId,
          category,
          source,
          leaseId: lease.leaseId,
          sentAt: Number.NEGATIVE_INFINITY,
        };
        home.entities.set(entityId, entity);
        if (pose) placed.push({ entity, shown: shownOf({ pose, quality, actorId }, updatedAt) });
      }
      home.leases.set(lease.leaseId, lease);
      renew(homeId, home, lease);
      for (const { entity, shown } of placed) write(home, entity, shown);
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
      take(lease, clock.now(), LIVE_LIMITS.writesPerSecond, 'per lease');
      const touched = [...input.poses.map(({ entityId }) => entityId), ...(input.hide ?? [])];
      const foreign = touched.find((entityId) => !lease.entityIds.has(entityId));
      if (foreign) throw refused('forbidden', `Entity "${foreign}" is not this lease's`);
      const named = input.poses.find(
        ({ entityId, actorId }) =>
          actorId !== undefined && home.entities.get(entityId)?.category !== 'pet',
      );
      if (named) throw refused('invalid', `Entity "${named.entityId}" is not a pet`);
      if (input.seq <= lease.seq) return { outcome: 'stale', accepted: false, seq: lease.seq };
      lease.seq = input.seq;
      renew(homeId, home, lease);
      const updatedAt = new Date(clock.now()).toISOString();
      for (const { entityId, ...observed } of input.poses) {
        const entity = home.entities.get(entityId);
        if (entity) write(home, entity, shownOf(observed, updatedAt));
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

    watch(homeId: HomeId, viewer: LiveViewer) {
      const home = homeOf(homeId);
      home.viewers.add(viewer);
      viewer({ type: 'snapshot', ...whole(homeId) });
      return () => {
        home.viewers.delete(viewer);
        tidy(homeId, home);
      };
    },
  };
}

export type LiveFeed = ReturnType<typeof liveFeed>;
