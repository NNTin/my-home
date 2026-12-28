import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  AGENT_ROSTER,
  AGENT_SLOTS,
  rosterName,
  LIVE_DEVICE_MAX_HEIGHT,
  LIVE_LIMITS,
  LiveDevice,
  LiveDoor,
  LiveDoorObservation,
  LiveEntity,
  LiveEntityId,
  liveFrame,
  liveFrames,
  LiveLease,
  LiveLeaseHeaders,
  LiveEntityParams,
  LiveLeaseId,
  LiveLeaseParams,
  LiveLeaseRequest,
  LiveMessage,
  LivePose,
  LivePublish,
  LivePublished,
  LiveQuality,
  LiveSnapshot,
} from './index';

const id = (n: number, fill = 'a') => fill.repeat(n);
const position = { x: 1, y: 0, z: -1 };
const pose = { position, yaw: 0.5, levelId: 'souterrain' };
const quality = { state: 'tracking', confidence: 0.5 };
const entity = {
  entityId: 'entity-0001',
  category: 'person',
  source: 'walk',
  pose,
  quality,
  updatedAt: '2026-12-11T10:00:00.000Z',
};
const lease = {
  leaseId: 'lease-0001',
  secret: id(16, 's'),
  entityIds: ['entity-0001'],
  keepaliveMs: 1000,
  expiryMs: 5000,
  updatesPerSecond: 10,
};
const leaseEntity = { category: 'person', source: 'walk', pose, quality };
const posed = { entityId: 'entity-0001', pose, quality };
const observation = { angle: 30, confidence: 0.8 };
const door = { openingId: 'door-a', ...observation, observedAt: '2026-12-16T10:00:00.000Z' };

const ok = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;

describe('the ids of the live contract', () => {
  it.each([
    ['LiveEntityId', LiveEntityId],
    ['LiveLeaseId', LiveLeaseId],
  ] as const)('%s takes 8 to 64 letters, digits, "_" and "-", and nothing else', (_, schema) => {
    for (const good of [id(8), id(64), 'Az09_-Az', `${id(30)}-${id(33, 'B')}`])
      expect(ok(schema, good), good).toBe(true);
    for (const bad of [
      id(7),
      id(65),
      '',
      'abcd/efgh',
      '../../x/abcdefgh',
      'abcdefgh!',
      '!abcdefgh',
      ' abcdefgh',
      'abcdefgh\n',
      'abcd efgh',
      'abcdéfgh',
    ])
      expect(ok(schema, bad), JSON.stringify(bad)).toBe(false);
  });
});

describe('the strict objects of the live contract', () => {
  const cases: [string, z.ZodType, Record<string, unknown>, string[]][] = [
    ['LivePose', LivePose, pose, ['position']],
    ['LiveQuality', LiveQuality, quality, ['state']],
    ['LiveEntity', LiveEntity, entity, ['entityId', 'category', 'source', 'pose', 'updatedAt']],
    ['LiveSnapshot', LiveSnapshot, { entities: [entity] }, ['entities']],
    ['a snapshot message', LiveMessage, { type: 'snapshot', entities: [] }, ['type', 'entities']],
    ['a pose message', LiveMessage, { type: 'pose', entity }, ['type', 'entity']],
    ['LiveDoorObservation', LiveDoorObservation, observation, ['angle', 'confidence']],
    ['LiveDoor', LiveDoor, door, ['openingId', 'angle', 'confidence', 'observedAt']],
    [
      'a snapshot message with doors',
      LiveMessage,
      { type: 'snapshot', entities: [], doors: [door] },
      ['type', 'entities'],
    ],
    ['a door message', LiveMessage, { type: 'door', door }, ['type', 'door']],
    [
      'a door-gone message',
      LiveMessage,
      { type: 'door-gone', openingId: 'door-a' },
      ['type', 'openingId'],
    ],
    [
      'a gone message',
      LiveMessage,
      { type: 'gone', entityId: 'entity-0001', reason: 'removed' },
      ['type', 'entityId', 'reason'],
    ],
    ['LiveLeaseRequest', LiveLeaseRequest, { entities: [leaseEntity] }, ['entities']],
    ['LiveLease', LiveLease, lease, Object.keys(lease)],
    ['LivePublish', LivePublish, { seq: 1, poses: [posed], hide: [] }, ['seq', 'poses']],
    [
      'an accepted write',
      LivePublished,
      { outcome: 'accepted', accepted: true, seq: 3 },
      ['outcome', 'accepted', 'seq'],
    ],
    [
      'a stale write',
      LivePublished,
      { outcome: 'stale', accepted: false, seq: 3 },
      ['outcome', 'accepted', 'seq'],
    ],
    [
      'an expired write',
      LivePublished,
      { outcome: 'expired', accepted: false, seq: -1, expired: true },
      ['outcome', 'accepted', 'seq', 'expired'],
    ],
  ];

  it.each(cases)(
    '%s takes its example, and refuses a missing key and an extra key',
    (_, schema, value, keys) => {
      expect(ok(schema, value)).toBe(true);
      expect(ok(schema, { ...value, extra: 1 })).toBe(false);
      for (const key of keys)
        expect(
          ok(schema, Object.fromEntries(Object.entries(value).filter(([k]) => k !== key))),
          key,
        ).toBe(false);
    },
  );

  it('takes a door from closed to fully open, and a confidence from 0 to 1', () => {
    for (const angle of [0, 30, 90])
      expect(ok(LiveDoorObservation, { ...observation, angle })).toBe(true);
    for (const angle of [-0.1, 90.1, Number.NaN])
      expect(ok(LiveDoorObservation, { ...observation, angle }), String(angle)).toBe(false);
    for (const confidence of [-0.1, 1.1])
      expect(ok(LiveDoorObservation, { ...observation, confidence })).toBe(false);
  });

  it('lets a pet be known by its actor, and nobody and nothing else', () => {
    const actorId = 'chili';
    const pet = { ...entity, category: 'pet', source: 'camera-track', actorId };
    expect(LiveEntity.parse(pet)).toEqual(pet);
    const asked = { category: 'pet', source: 'camera-track', pose, actorId };
    expect(LiveLeaseRequest.parse({ entities: [asked] })).toEqual({ entities: [asked] });
    expect(LivePublish.parse({ seq: 1, poses: [{ ...posed, actorId }] }).poses[0]).toEqual({
      ...posed,
      actorId,
    });
    for (const category of ['person', 'robot']) {
      const refused = LiveEntity.safeParse({ ...pet, category });
      expect(refused.error?.issues).toMatchObject([
        { path: ['actorId'], message: 'Only a pet can be known by its actor' },
      ]);
      expect(ok(LiveLeaseRequest, { entities: [{ ...asked, category }] })).toBe(false);
    }
    for (const bad of ['', 'Chili', 'chi li', '-chili', id(65)]) {
      expect(ok(LiveEntity, { ...pet, actorId: bad }), bad).toBe(false);
      expect(ok(LiveLeaseRequest, { entities: [{ ...asked, actorId: bad }] }), bad).toBe(false);
      expect(ok(LivePublish, { seq: 1, poses: [{ ...posed, actorId: bad }] }), bad).toBe(false);
    }
  });

  it('gives an agent its slot, role, activity and spot, and nobody and nothing else', () => {
    const agent = { slot: 1, role: 'worker', activity: 'code', spotId: 'ground-floor-desk-1:1' };
    const figure = { ...entity, category: 'agent', source: 'synthetic', agent };
    delete (figure as Partial<typeof figure>).quality;
    expect(LiveEntity.parse(figure)).toEqual(figure);
    expect(LiveEntity.safeParse({ ...figure, agent: undefined }).error?.issues).toMatchObject([
      { path: ['agent'], message: 'An agent, and only an agent, carries its agent fields' },
    ]);
    for (const category of ['person', 'robot', 'pet'])
      expect(ok(LiveEntity, { ...figure, category }), category).toBe(false);
    const asked = { category: 'agent', source: 'agent-activity', pose, agent };
    expect(LiveLeaseRequest.parse({ entities: [asked] })).toEqual({ entities: [asked] });
    const unposed = { category: 'agent', source: 'agent-activity' };
    expect(ok(LiveLeaseRequest, { entities: [unposed] })).toBe(true);
    expect(ok(LiveLeaseRequest, { entities: [{ ...unposed, agent }] })).toBe(false);
    expect(ok(LiveLeaseRequest, { entities: [{ ...asked, agent: undefined }] })).toBe(false);
    expect(ok(LiveLeaseRequest, { entities: [{ ...asked, category: 'person' }] })).toBe(false);
    expect(ok(LivePublish, { seq: 1, poses: [{ ...posed, agent }] })).toBe(true);
    for (const bad of [
      { ...agent, slot: 0 },
      { ...agent, slot: 9 },
      { ...agent, slot: 1.5 },
      { ...agent, role: 'reviewer' },
      { ...agent, activity: 'sleep' },
      { ...agent, spotId: 'a desk' },
      { ...agent, name: 'Ada' },
      { ...agent, title: 'Fix the stair' },
      { slot: 1, role: 'worker', activity: 'code' },
    ]) {
      expect(ok(LiveEntity, { ...figure, agent: bad }), JSON.stringify(bad)).toBe(false);
      expect(ok(LiveLeaseRequest, { entities: [{ ...asked, agent: bad }] })).toBe(false);
      expect(ok(LivePublish, { seq: 1, poses: [{ ...posed, agent: bad }] })).toBe(false);
    }
  });

  it('names the agent of every slot from an invented roster', () => {
    expect(AGENT_ROSTER).toHaveLength(AGENT_SLOTS);
    expect(new Set(AGENT_ROSTER).size).toBe(AGENT_SLOTS);
    expect([1, 2, 3].map(rosterName)).toEqual(['Ada', 'Bo', 'Cy']);
  });

  it('takes a pose with or without a device, and a device only whole', () => {
    const device = { height: 1.3, pitch: -0.2, roll: 0.1 };
    expect(LivePose.parse(pose)).not.toHaveProperty('device');
    expect(LivePose.parse({ ...pose, device })).toEqual({ ...pose, device });
    expect(LiveDevice.parse(device)).toEqual(device);
    expect(ok(LivePublish, { seq: 1, poses: [{ ...posed, pose: { ...pose, device } }] })).toBe(
      true,
    );
    expect(ok(LiveEntity, { ...entity, pose: { ...pose, device } })).toBe(true);
    expect(ok(LivePose, { ...pose, device: { height: 1.3, pitch: 0 } })).toBe(false);
    expect(ok(LivePose, { ...pose, device: { ...device, yaw: 0 } })).toBe(false);
    expect(ok(LivePose, { ...pose, device: null })).toBe(false);
  });

  it('refuses an extra or a missing key in the nested objects', () => {
    expect(ok(LivePose, { ...pose, position: { ...position, w: 0 } })).toBe(false);
    expect(ok(LivePose, { ...pose, position: { x: 0, y: 0 } })).toBe(false);
    expect(ok(LiveEntity, { ...entity, quality: { ...quality, extra: 1 } })).toBe(false);
    expect(ok(LiveLeaseRequest, { entities: [{ ...leaseEntity, extra: 1 }] })).toBe(false);
    expect(ok(LiveLeaseRequest, { entities: [{ category: 'person' }] })).toBe(false);
    expect(ok(LiveLeaseRequest, { entities: [{ category: 'person', source: 'walk' }] })).toBe(true);
    expect(ok(LivePublish, { seq: 1, poses: [{ ...posed, extra: 1 }] })).toBe(false);
    expect(ok(LivePublish, { seq: 1, poses: [{ entityId: 'entity-0001' }] })).toBe(false);
  });
});

describe('the bounds of the live contract, each from both sides', () => {
  const at = (x: number) => ({ ...pose, position: { ...position, x } });

  it('holds positions within 10 km and confidence within 0 and 1', () => {
    expect([10_000, -10_000].map((x) => ok(LivePose, at(x)))).toEqual([true, true]);
    expect([10_000.001, -10_000.001].map((x) => ok(LivePose, at(x)))).toEqual([false, false]);
    expect([0, 1].map((c) => ok(LiveQuality, { state: 'limited', confidence: c }))).toEqual([
      true,
      true,
    ]);
    expect([-0.01, 1.01].map((c) => ok(LiveQuality, { state: 'limited', confidence: c }))).toEqual([
      false,
      false,
    ]);
  });

  it('holds a device between the floor and 3 m, its pitch within a quarter turn and its roll within half a turn', () => {
    const device = { height: 1.3, pitch: 0, roll: 0 };
    const held = (changed: object) => ok(LivePose, { ...pose, device: { ...device, ...changed } });
    expect([0, LIVE_DEVICE_MAX_HEIGHT].map((height) => held({ height }))).toEqual([true, true]);
    expect([-0.01, LIVE_DEVICE_MAX_HEIGHT + 0.01].map((height) => held({ height }))).toEqual([
      false,
      false,
    ]);
    expect([Math.PI / 2, -Math.PI / 2].map((pitch) => held({ pitch }))).toEqual([true, true]);
    expect([1.58, -1.58].map((pitch) => held({ pitch }))).toEqual([false, false]);
    expect([Math.PI, -Math.PI].map((roll) => held({ roll }))).toEqual([true, true]);
    expect([3.15, -3.15].map((roll) => held({ roll }))).toEqual([false, false]);
  });

  it('names a level by an id', () => {
    expect(ok(LivePose, { ...pose, levelId: id(64) })).toBe(true);
    for (const levelId of ['', id(65), 'a/b', '-souterrain'])
      expect(ok(LivePose, { ...pose, levelId }), levelId).toBe(false);
  });

  it('leases 1 to entitiesPerLease entities', () => {
    const entities = (n: number) => ({ entities: Array.from({ length: n }, () => leaseEntity) });
    expect(ok(LiveLeaseRequest, entities(1))).toBe(true);
    expect(ok(LiveLeaseRequest, entities(LIVE_LIMITS.entitiesPerLease))).toBe(true);
    expect(ok(LiveLeaseRequest, entities(0))).toBe(false);
    expect(ok(LiveLeaseRequest, entities(LIVE_LIMITS.entitiesPerLease + 1))).toBe(false);
  });

  it('gives a lease a secret of 16 characters or more, an entity, and whole positive timings', () => {
    expect(ok(LiveLease, { ...lease, secret: id(15) })).toBe(false);
    expect(ok(LiveLease, { ...lease, entityIds: [] })).toBe(false);
    for (const key of ['keepaliveMs', 'expiryMs', 'updatesPerSecond'] as const) {
      expect(ok(LiveLease, { ...lease, [key]: 1 }), key).toBe(true);
      expect(ok(LiveLease, { ...lease, [key]: 0 }), key).toBe(false);
      expect(ok(LiveLease, { ...lease, [key]: 1.5 }), key).toBe(false);
    }
  });

  it('holds the lease header between 16 and 200 characters', () => {
    const header = (n: number) => ok(LiveLeaseHeaders, { 'x-live-lease': id(n) });
    expect([16, 200].map(header)).toEqual([true, true]);
    expect([15, 201].map(header)).toEqual([false, false]);
  });

  it('numbers a write from 0 to the largest safe integer, with up to entitiesPerLease poses and hides', () => {
    const write = (seq: number, n = 0, hidden = 0) => ({
      seq,
      poses: Array.from({ length: n }, (_, i) => ({ entityId: `entity-000${i}`, pose })),
      hide: Array.from({ length: hidden }, (_, i) => `hidden-000${i}`),
    });
    expect(ok(LivePublish, write(0))).toBe(true);
    expect(ok(LivePublish, write(Number.MAX_SAFE_INTEGER))).toBe(true);
    for (const seq of [-1, 1.5, Number.MAX_SAFE_INTEGER + 2])
      expect(ok(LivePublish, write(seq)), String(seq)).toBe(false);
    const most = LIVE_LIMITS.entitiesPerLease;
    expect(ok(LivePublish, write(1, most, most))).toBe(true);
    expect(ok(LivePublish, write(1, most + 1))).toBe(false);
    expect(ok(LivePublish, write(1, 0, most + 1))).toBe(false);
  });
});

describe('a write names each entity once', () => {
  const posing = (...ids: string[]) => ids.map((entityId) => ({ entityId, pose }));

  it('refuses an entity posed twice, hidden twice, or both posed and hidden', () => {
    expect(
      ok(LivePublish, {
        seq: 1,
        poses: posing('entity-0001', 'entity-0002'),
        hide: ['entity-0003'],
      }),
    ).toBe(true);
    const twicePosed = LivePublish.safeParse({
      seq: 1,
      poses: posing('entity-0001', 'entity-0001'),
    });
    expect(twicePosed.error?.issues[0]).toMatchObject({
      code: 'custom',
      message: 'Entity "entity-0001" is named twice',
    });
    const twiceHidden = LivePublish.safeParse({
      seq: 1,
      poses: [],
      hide: ['entity-0002', 'entity-0002'],
    });
    expect(twiceHidden.error?.issues[0]?.message).toBe('Entity "entity-0002" is named twice');
    const both = LivePublish.safeParse({
      seq: 1,
      poses: posing('entity-0001'),
      hide: ['entity-0001'],
    });
    expect(both.error?.issues.map(({ code, message }) => ({ code, message }))).toEqual([
      { code: 'custom', message: 'Entity "entity-0001" is both posed and hidden' },
    ]);
  });
});

describe('the outcome of a write', () => {
  it('is accepted, stale or expired, and its old fields agree with it', () => {
    for (const seq of [0, Number.MAX_SAFE_INTEGER]) {
      expect(ok(LivePublished, { outcome: 'accepted', accepted: true, seq })).toBe(true);
      expect(ok(LivePublished, { outcome: 'stale', accepted: false, seq })).toBe(true);
    }
    for (const refused of [
      { outcome: 'accepted', accepted: true, seq: -1 },
      { outcome: 'accepted', accepted: false, seq: 1 },
      { outcome: 'accepted', accepted: true, seq: 1, expired: true },
      { outcome: 'stale', accepted: true, seq: 1 },
      { outcome: 'stale', accepted: false, seq: -1 },
      { outcome: 'expired', accepted: false, seq: 0, expired: true },
      { outcome: 'expired', accepted: true, seq: -1, expired: true },
      { outcome: 'expired', accepted: false, seq: -1 },
      { outcome: 'lost', accepted: false, seq: 1 },
      { accepted: true, seq: 1 },
    ])
      expect(ok(LivePublished, refused), JSON.stringify(refused)).toBe(false);
  });
});

describe('the parameters of a lease route', () => {
  it('name a home, a lease and an entity by their ids', () => {
    const lease = { id: 'home-a', leaseId: 'lease-0001' };
    expect(LiveLeaseParams.parse(lease)).toEqual(lease);
    expect(LiveEntityParams.parse({ ...lease, entityId: 'entity-0001' })).toMatchObject(lease);
    expect(ok(LiveLeaseParams, { ...lease, leaseId: 'short' })).toBe(false);
    expect(ok(LiveLeaseParams, { ...lease, id: '../home' })).toBe(false);
    expect(ok(LiveEntityParams, { ...lease, entityId: 'abcd/efgh' })).toBe(false);
    expect(ok(LiveEntityParams, lease)).toBe(false);
  });
});

describe('the server-sent frames of the feed', () => {
  const gone = { type: 'gone', entityId: 'entity-0001', reason: 'expired' } as const;
  const read = (text: string) => {
    const frames = liveFrames(text);
    const messages: LiveMessage[] = [];
    for (let step = frames.next(); ; step = frames.next()) {
      if (step.done) return { messages, rest: step.value };
      messages.push(step.value);
    }
  };

  it('writes one data line and a blank line', () => {
    expect(liveFrame(gone)).toBe(`data: ${JSON.stringify(gone)}\n\n`);
  });

  it('reads past a leading blank line, with or without a space after "data:"', () => {
    expect(read(`\n\ndata:${JSON.stringify(gone)}\n\n`)).toEqual({ messages: [gone], rest: '' });
    expect(read(`data:   ${JSON.stringify(gone)}\n\n`).messages).toEqual([gone]);
  });

  it('joins a multi-line data field, and skips other fields and comments', () => {
    const [head, tail] = [`{"type":"gone","entityId":"entity-0001",`, `"reason":"expired"}`];
    expect(
      read(`event: live\ndata: ${head}\nid: 7\ndata: ${tail}\n\n: keepalive\n\n`).messages,
    ).toEqual([gone]);
  });

  it('reads a data field of only spaces as no message', () => {
    expect(read(`data:   \n\n${liveFrame(gone)}`)).toEqual({ messages: [gone], rest: '' });
  });

  it('gives back the unfinished rest', () => {
    const whole = liveFrame(gone);
    expect(read(`${whole}${whole.slice(0, 9)}`)).toEqual({
      messages: [gone],
      rest: whole.slice(0, 9),
    });
    expect(read('data: {"type"')).toEqual({ messages: [], rest: 'data: {"type"' });
  });
});
