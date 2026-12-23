import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { sampleMoves, share } from './perf-live.mjs';

describe('the marker the perf check shares', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setInterval'] }));
  afterEach(() => mock.timers.reset());

  it('writes a pose when it moves and an empty keepalive when it stands still, as the app does', async () => {
    const writes = [];
    const api = async (method, path, body) => {
      if (method === 'POST') return { leaseId: 'lease', secret: 'secret', entityIds: ['someone'] };
      writes.push(body);
      return null;
    };
    const shared = await share(api, 'home', { x: 1, z: 2 });
    mock.timers.tick(2000);
    await shared.move(1.5);
    await shared.stop();
    mock.timers.tick(5000);
    const at = (x) => [{ entityId: 'someone', pose: { position: { x, y: 0, z: 2 }, yaw: 0 } }];
    assert.deepEqual(writes, [
      { seq: 0, poses: at(1) },
      { seq: 1, poses: [] },
      { seq: 2, poses: [] },
      { seq: 3, poses: at(1.5) },
    ]);
  });
});

describe('the samples from a written pose to the roster', () => {
  it('moves only on a settled view, one pose at a time, and leaves the view settled', async () => {
    const steps = [];
    const moves = await sampleMoves(10, {
      settle: async () => void steps.push('settled'),
      move: async (x) => {
        steps.push(`to ${x}`);
        return performance.now();
      },
      see: async (x) => {
        steps.push(`seen ${x}`);
        if (steps.length > 12) throw new Error('not seen');
      },
    });
    const one = (x) => ['settled', `to ${x}`, `seen ${x}`];
    assert.deepEqual(steps, [...[10.5, 9.5, 10.5, 9.5, 10.5].flatMap(one), 'settled']);
    assert.deepEqual(
      moves.map(({ x }) => x),
      [10.5, 9.5, 10.5, 9.5, 10.5],
    );
    assert.deepEqual(
      moves.map(({ seen }) => seen === null),
      [false, false, false, false, true],
    );
  });
});
