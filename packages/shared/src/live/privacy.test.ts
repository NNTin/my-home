import { describe, expect, it } from 'vitest';
import { LiveMessage } from './index';
import { privateLeak } from './privacy';

const at = '2026-12-28T10:00:00.000Z';
const pose = { position: { x: 3.6, y: 0, z: -7.6 }, yaw: 0.5, levelId: 'first-floor' };
const entity = {
  entityId: 'Qz3_x-9AbcDeFgHi',
  category: 'person',
  source: 'synthetic',
  pose,
  quality: { state: 'tracking', confidence: 0.8 },
  updatedAt: at,
} as const;
const agent = {
  entityId: 'Ag3_x-9AbcDeFgHi',
  category: 'agent',
  source: 'synthetic',
  pose,
  agent: { slot: 1, role: 'worker', activity: 'code', spotId: 'ground-floor-desk-1:1' },
  updatedAt: at,
} as const;
const door = { openingId: 'ground-floor-door-3', angle: 30, confidence: 0.8, observedAt: at };
const status = {
  statusId: 'first-floor-server-rack-1/unit-2',
  state: 'ok',
  observedAt: at,
} as const;

export const ONE_OF_EACH: { [T in LiveMessage['type']]: Extract<LiveMessage, { type: T }> } = {
  snapshot: { type: 'snapshot', entities: [entity, agent], doors: [door], status: [status] },
  pose: { type: 'pose', entity: agent },
  door: { type: 'door', door },
  'door-gone': { type: 'door-gone', openingId: door.openingId },
  status: { type: 'status', status: [status, { ...status, state: 'unknown' }] },
  gone: { type: 'gone', entityId: entity.entityId, reason: 'expired' },
};

describe('the privacy check of the live messages', () => {
  it('has a message of every type, and passes each', () => {
    const types = LiveMessage.options.map((option) => option.shape.type.value);
    expect(Object.keys(ONE_OF_EACH).sort()).toEqual([...types].sort());
    for (const message of Object.values(ONE_OF_EACH)) {
      expect(LiveMessage.parse(message)).toEqual(message);
      expect(privateLeak(message)).toBeUndefined();
    }
  });

  it.each([
    ['a URL', 'http://my-home-masks:3200'],
    ['a URL', 'postgres://user@db/home'],
    ['an IP address', '10.0.3.17'],
    ['an IP address', 'fe80::1'],
    ['an IP address', '2001:db8:0:0:1'],
    ['a host-like name', 'my-home-api.my-home.svc.cluster.local'],
    ['a host-like name', 'home-staging.nntin.xyz'],
    ['a host-like name', 'localhost'],
    ['a token-like string', 'ghp_abcdefghijklmnop'],
    ['a token-like string', 'eyJhbGciOiJIUzI1NiJ9'],
    ['a token-like string', 'Bearer x'],
    ['a token-like string', 'q8Zr2LmN0vXy7TbWc4Ks5Jd'],
    ['a token-like string', 'a'.repeat(16) + '0123456789abcdef'],
  ])('refuses %s: %s', (what, text) => {
    expect(privateLeak({ type: 'status', label: text })).toContain(what);
    expect(privateLeak({ nested: [{ [text]: 1 }] })).toContain(what);
  });

  it('lets ids, states, times and numbers through', () => {
    for (const text of [
      'first-floor-server-rack-1/unit-2',
      'ground-floor-reception-wait',
      'Database: ok',
      at,
      'Qz3_x-9AbcDeFgHi',
    ])
      expect(privateLeak({ text }), text).toBeUndefined();
    expect(privateLeak({ x: 10.5, y: 192.168, at: 1 })).toBeUndefined();
  });
});
