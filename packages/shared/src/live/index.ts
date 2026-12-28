import { z } from 'zod';
import { SPOT_ACTIVITIES } from '../catalog/spot-kinds';
import { AgentRole, AgentSlot } from '../model/agent-roster';
import { ActorId, SpotId } from '../model/actors';
import { DOOR_OPEN_DEGREES } from '../model/door-swing';
import { HomeId, Id } from '../model/home-model';
import { CLUSTER_SERVICES, PUBLISHED_SERVICES } from '../model/service-status';

export {
  AGENT_ROLES,
  AGENT_ROSTER,
  AGENT_SLOTS,
  AgentRole,
  AgentSlot,
  rosterName,
} from '../model/agent-roster';

export const LIVE_CATEGORIES = ['person', 'robot', 'pet', 'agent'] as const;
export const LIVE_SOURCES = [
  'walk',
  'android-tracking',
  'synthetic',
  'vacuum',
  'camera-track',
  'agent-activity',
] as const;

export const LIVE_LIFECYCLE = {
  keepaliveMs: 1000,
  expiryMs: 5000,
  updatesPerSecond: 10,
  streamHeartbeatMs: 15_000,
} as const;

export const LIVE_LIMITS = {
  writesPerSecond: 20,
  bodyBytes: 4096,
  entitiesPerLease: 8,
  entitiesPerHome: 32,
} as const;

export const LIVE_LAST_KNOWN = {
  perHome: 8,
  reachM: 1.5,
  reachMPerS: 1.5,
} as const;

export const LIVE_DOORS = {
  writesPerSecond: 10,
  changeDegrees: 5,
  repeatMs: 2000,
  leastConfidence: 0.6,
} as const;

export const LIVE_STATUS = {
  probeEveryMs: 15_000,
  slowMs: 1000,
  probeTimeoutMs: 10_000,
  failuresForDown: 2,
} as const;

export const LIVE_LEASE_HEADER = 'x-live-lease';

export const LiveCategory = z.enum(LIVE_CATEGORIES);
export type LiveCategory = z.infer<typeof LiveCategory>;

export const LiveSource = z.enum(LIVE_SOURCES);
export type LiveSource = z.infer<typeof LiveSource>;

export const LiveEntityId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export type LiveEntityId = z.infer<typeof LiveEntityId>;

export const LiveLeaseId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export type LiveLeaseId = z.infer<typeof LiveLeaseId>;

const metres = z.number().finite().min(-10_000).max(10_000);

export const LIVE_DEVICE_MAX_HEIGHT = 3;

export const LiveDevice = z.strictObject({
  height: z.number().min(0).max(LIVE_DEVICE_MAX_HEIGHT),
  pitch: z
    .number()
    .min(-Math.PI / 2)
    .max(Math.PI / 2),
  roll: z.number().min(-Math.PI).max(Math.PI),
});
export type LiveDevice = z.infer<typeof LiveDevice>;

export const LivePose = z.strictObject({
  position: z.strictObject({ x: metres, y: metres, z: metres }),
  yaw: z.number().finite().optional(),
  levelId: Id.optional(),
  device: LiveDevice.optional(),
});
export type LivePose = z.infer<typeof LivePose>;

const confidence = z.number().min(0).max(1).optional();

export const LiveQuality = z.strictObject({ state: z.enum(['tracking', 'limited']), confidence });
export type LiveQuality = z.infer<typeof LiveQuality>;

export const LiveShownQuality = z.strictObject({
  state: z.enum(['tracking', 'limited', 'last-known']),
  confidence,
});
export type LiveShownQuality = z.infer<typeof LiveShownQuality>;

const onlyPetsAreKnown = {
  check: ({ category, actorId }: { category: LiveCategory; actorId?: ActorId | undefined }) =>
    category === 'pet' || actorId === undefined,
  params: { path: ['actorId'], message: 'Only a pet can be known by its actor' },
};

export const LiveAgent = z.strictObject({
  slot: AgentSlot,
  role: AgentRole,
  activity: z.enum(SPOT_ACTIVITIES),
  spotId: SpotId,
});
export type LiveAgent = z.infer<typeof LiveAgent>;

const onlyAgentsHaveAgents = {
  check: ({ category, agent }: { category: LiveCategory; agent?: LiveAgent | undefined }) =>
    (category === 'agent') === (agent !== undefined),
  params: { path: ['agent'], message: 'An agent, and only an agent, carries its agent fields' },
};

export const LiveEntity = z
  .strictObject({
    entityId: LiveEntityId,
    category: LiveCategory,
    source: LiveSource,
    pose: LivePose,
    quality: LiveShownQuality.optional(),
    actorId: ActorId.optional(),
    agent: LiveAgent.optional(),
    updatedAt: z.iso.datetime(),
  })
  .refine(onlyPetsAreKnown.check, onlyPetsAreKnown.params)
  .refine(onlyAgentsHaveAgents.check, onlyAgentsHaveAgents.params);
export type LiveEntity = z.infer<typeof LiveEntity>;

export const LiveDoorAngle = z.number().min(0).max(DOOR_OPEN_DEGREES);

export const LiveDoorObservation = z.strictObject({
  angle: LiveDoorAngle,
  confidence: z.number().min(0).max(1),
});
export type LiveDoorObservation = z.infer<typeof LiveDoorObservation>;

export const LiveDoor = LiveDoorObservation.extend({
  openingId: Id,
  observedAt: z.iso.datetime(),
});
export type LiveDoor = z.infer<typeof LiveDoor>;

export const LIVE_STATUS_STATES = ['ok', 'degraded', 'down', 'unknown'] as const;
export const LiveStatusState = z.enum(LIVE_STATUS_STATES);
export type LiveStatusState = z.infer<typeof LiveStatusState>;

export const LiveStatusId = z
  .string()
  .max(128)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*\/[a-z]+(?:-[0-9]+)*$/,
    'A status id is "<placement>/<element>"',
  );
export type LiveStatusId = z.infer<typeof LiveStatusId>;

export const LiveStatus = z.strictObject({
  statusId: LiveStatusId,
  state: LiveStatusState,
  observedAt: z.iso.datetime(),
});
export type LiveStatus = z.infer<typeof LiveStatus>;

export const LiveStatusObservation = z.strictObject({
  service: z.enum([...PUBLISHED_SERVICES, ...CLUSTER_SERVICES]),
  observedAt: z.iso.datetime(),
  status: z
    .array(z.strictObject({ statusId: LiveStatusId, state: LiveStatusState }))
    .min(1)
    .max(32),
});
export type LiveStatusObservation = z.infer<typeof LiveStatusObservation>;

export const LiveStatusWrite = LiveStatusObservation.extend({
  service: z.enum(PUBLISHED_SERVICES),
});
export type LiveStatusWrite = z.infer<typeof LiveStatusWrite>;

export const LiveStatusWritten = z.strictObject({ status: z.array(LiveStatus) });
export type LiveStatusWritten = z.infer<typeof LiveStatusWritten>;

const doors = z.array(LiveDoor).optional();
const status = z.array(LiveStatus).optional();

export const LiveSnapshot = z.strictObject({ entities: z.array(LiveEntity), doors, status });
export type LiveSnapshot = z.infer<typeof LiveSnapshot>;

export const LiveMessage = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('snapshot'), entities: z.array(LiveEntity), doors, status }),
  z.strictObject({ type: z.literal('pose'), entity: LiveEntity }),
  z.strictObject({ type: z.literal('door'), door: LiveDoor }),
  z.strictObject({ type: z.literal('door-gone'), openingId: Id }),
  z.strictObject({ type: z.literal('status'), status: z.array(LiveStatus).min(1) }),
  z.strictObject({
    type: z.literal('gone'),
    entityId: LiveEntityId,
    reason: z.enum(['removed', 'expired', 'replaced']),
  }),
]);
export type LiveMessage = z.infer<typeof LiveMessage>;

export const LiveLeaseRequest = z.strictObject({
  entities: z
    .array(
      z
        .strictObject({
          category: LiveCategory,
          source: LiveSource,
          pose: LivePose.optional(),
          quality: LiveQuality.optional(),
          actorId: ActorId.optional(),
          agent: LiveAgent.optional(),
        })
        .refine(onlyPetsAreKnown.check, onlyPetsAreKnown.params)
        .refine(
          ({ category, pose, agent }) =>
            category === 'agent' ? (pose === undefined) === (agent === undefined) : !agent,
          {
            path: ['agent'],
            message: 'An agent carries its agent fields with its pose, and only an agent',
          },
        ),
    )
    .min(1)
    .max(LIVE_LIMITS.entitiesPerLease),
});
export type LiveLeaseRequest = z.infer<typeof LiveLeaseRequest>;

export const LiveLease = z.strictObject({
  leaseId: LiveLeaseId,
  secret: z.string().min(16),
  entityIds: z.array(LiveEntityId).min(1),
  keepaliveMs: z.number().int().positive(),
  expiryMs: z.number().int().positive(),
  updatesPerSecond: z.number().int().positive(),
});
export type LiveLease = z.infer<typeof LiveLease>;

const twice = (ids: readonly string[]) => ids.find((id, i) => ids.indexOf(id) !== i);

export const LivePublish = z
  .strictObject({
    seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    poses: z
      .array(
        z.strictObject({
          entityId: LiveEntityId,
          pose: LivePose,
          quality: LiveQuality.optional(),
          actorId: ActorId.optional(),
          agent: LiveAgent.optional(),
        }),
      )
      .max(LIVE_LIMITS.entitiesPerLease),
    hide: z.array(LiveEntityId).max(LIVE_LIMITS.entitiesPerLease).optional(),
  })
  .superRefine(({ poses, hide = [] }, ctx) => {
    const posed = poses.map(({ entityId }) => entityId);
    const again = twice(posed) ?? twice(hide);
    if (again !== undefined)
      ctx.addIssue({ code: 'custom', message: `Entity "${again}" is named twice` });
    const both = hide.find((entityId) => posed.includes(entityId));
    if (both !== undefined)
      ctx.addIssue({ code: 'custom', message: `Entity "${both}" is both posed and hidden` });
  });
export type LivePublish = z.infer<typeof LivePublish>;

const LiveWriteSeq = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const LivePublished = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('accepted'), accepted: z.literal(true), seq: LiveWriteSeq }),
  z.strictObject({ outcome: z.literal('stale'), accepted: z.literal(false), seq: LiveWriteSeq }),
  z.strictObject({
    outcome: z.literal('expired'),
    accepted: z.literal(false),
    seq: z.literal(-1),
    expired: z.literal(true),
  }),
]);
export type LivePublished = z.infer<typeof LivePublished>;

export const LiveLeaseParams = z.object({ id: HomeId, leaseId: LiveLeaseId });
export const LiveEntityParams = LiveLeaseParams.extend({ entityId: LiveEntityId });
export const LiveDoorParams = z.object({ id: HomeId, openingId: Id });
export const LiveLeaseHeaders = z.object({ [LIVE_LEASE_HEADER]: z.string().min(16).max(200) });

export function liveFrame(message: LiveMessage): string {
  return `data: ${JSON.stringify(LiveMessage.parse(message))}\n\n`;
}

export function* liveFrames(text: string): Generator<LiveMessage, string> {
  let rest = text;
  for (let end = rest.indexOf('\n\n'); end >= 0; end = rest.indexOf('\n\n')) {
    const data = rest
      .slice(0, end)
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    rest = rest.slice(end + 2);
    if (data) yield LiveMessage.parse(JSON.parse(data));
  }
  return rest;
}
export * from '../model/service-status';
export { privateLeak } from './privacy';
export { BACKUP_CRONJOB, type BackupStatus, backupStatus, KubeJob, KubeJobList } from './backups';
