import { describe, expect, it } from 'vitest';
import {
  LIVE_CATEGORIES,
  LIVE_SOURCES,
  LiveEntity,
  liveFrame,
  liveFrames,
  LiveLeaseRequest,
  LivePose,
  LivePublish,
} from './index';

const entity = {
  entityId: 'entity-0001',
  category: 'person',
  source: 'walk',
  pose: { position: { x: 1.2, y: 0, z: -3.4 }, yaw: Math.PI / 2, levelId: 'souterrain' },
  updatedAt: '2026-12-09T10:00:00.000Z',
};

describe('the live contract', () => {
  it('accepts a full pose and one with only a position', () => {
    expect(LivePose.parse(entity.pose)).toEqual(entity.pose);
    expect(LivePose.parse({ position: { x: 0, y: 0, z: 0 } })).toEqual({
      position: { x: 0, y: 0, z: 0 },
    });
  });

  it('accepts an entity with or without tracking quality', () => {
    expect(LiveEntity.parse(entity)).toEqual(entity);
    const tracked = {
      ...entity,
      source: 'android-tracking',
      quality: { state: 'limited', confidence: 0.4 },
    };
    expect(LiveEntity.parse(tracked)).toEqual(tracked);
  });

  it('refuses missing and invalid fields', () => {
    expect(LivePose.safeParse({ position: { x: 0, y: 0 } }).success).toBe(false);
    expect(LivePose.safeParse({ position: { x: Number.NaN, y: 0, z: 0 } }).success).toBe(false);
    expect(LivePose.safeParse({ position: { x: 0, y: 0, z: 0 }, yaw: Infinity }).success).toBe(
      false,
    );
    expect(LivePose.safeParse({ position: { x: 0, y: 0, z: 0 }, levelId: '' }).success).toBe(false);
    expect(LiveEntity.safeParse({ ...entity, pose: undefined }).success).toBe(false);
    expect(LiveEntity.safeParse({ ...entity, updatedAt: 'yesterday' }).success).toBe(false);
    expect(LiveEntity.safeParse({ ...entity, quality: { state: 'lost' } }).success).toBe(false);
    expect(
      LiveEntity.safeParse({ ...entity, quality: { state: 'tracking', confidence: 1.5 } }).success,
    ).toBe(false);
    expect(LiveEntity.safeParse({ ...entity, deviceId: 'pixel' }).success).toBe(false);
  });

  it('refuses unknown categories and sources, and knows the reserved ones', () => {
    expect(LiveEntity.safeParse({ ...entity, category: 'ghost' }).success).toBe(false);
    expect(LiveEntity.safeParse({ ...entity, source: 'satellite' }).success).toBe(false);
    expect(LIVE_CATEGORIES).toEqual(['person', 'robot', 'pet', 'agent']);
    expect(LIVE_SOURCES).toEqual([
      'walk',
      'android-tracking',
      'synthetic',
      'vacuum',
      'camera-track',
      'agent-activity',
    ]);
    for (const category of LIVE_CATEGORIES.filter((c) => c !== 'agent'))
      expect(LiveEntity.safeParse({ ...entity, category }).success).toBe(true);
    for (const source of LIVE_SOURCES)
      expect(LiveEntity.safeParse({ ...entity, source }).success).toBe(true);
  });

  it('bounds a lease request and a write', () => {
    expect(LiveLeaseRequest.safeParse({ entities: [] }).success).toBe(false);
    const many = Array.from({ length: 9 }, () => ({ category: 'pet', source: 'camera-track' }));
    expect(LiveLeaseRequest.safeParse({ entities: many }).success).toBe(false);
    expect(LivePublish.safeParse({ seq: -1, poses: [] }).success).toBe(false);
    expect(LivePublish.parse({ seq: 0, poses: [] })).toEqual({ seq: 0, poses: [] });
    expect(LivePublish.parse({ seq: 1, poses: [], hide: ['entity-0001'] }).hide).toEqual([
      'entity-0001',
    ]);
    expect(LivePublish.safeParse({ seq: 1, poses: [], hide: ['no'] }).success).toBe(false);
  });

  it('frames messages as server-sent events and reads them back across chunks', () => {
    const text =
      liveFrame({ type: 'snapshot', entities: [LiveEntity.parse(entity)] }) +
      ': keepalive\n\n' +
      liveFrame({ type: 'gone', entityId: entity.entityId, reason: 'expired' });
    const cut = text.length - 7;
    const first = liveFrames(text.slice(0, cut));
    const read = [];
    let step = first.next();
    for (; !step.done; step = first.next()) read.push(step.value);
    const second = liveFrames(step.value + text.slice(cut));
    for (step = second.next(); !step.done; step = second.next()) read.push(step.value);
    expect(read).toEqual([
      { type: 'snapshot', entities: [entity] },
      { type: 'gone', entityId: entity.entityId, reason: 'expired' },
    ]);
    expect(step.value).toBe('');
  });
});
