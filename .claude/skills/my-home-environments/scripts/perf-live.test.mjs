import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { goneLine, goneWait, sampleMoves, share } from './perf-live.mjs';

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

  it('keeps writing after one write failed, so a failed keepalive does not stop the later ones', async () => {
    const writes = [];
    let refuse = 1;
    const api = async (method, path, body) => {
      if (method === 'POST') return { leaseId: 'lease', secret: 'secret', entityIds: ['someone'] };
      writes.push(body.seq);
      if (body.poses.length === 0 && refuse-- > 0) throw new Error('PUT: HTTP 503');
      return null;
    };
    const shared = await share(api, 'home', { x: 1, z: 2 });
    mock.timers.tick(1000);
    await assert.doesNotReject(shared.move(1.5));
    mock.timers.tick(1000);
    await shared.stop();
    assert.deepEqual(writes, [0, 1, 2, 3]);
  });

  it('returns from its stop only once the last write is answered, and tells when that was', async () => {
    let hold = false;
    let release;
    const api = async (method) => {
      if (method === 'POST')
        return { leaseId: 'lease', secret: 'secret', entityIds: ['someone'], expiryMs: 5000 };
      if (hold) await new Promise((resolve) => (release = resolve));
      return null;
    };
    const shared = await share(api, 'home', { x: 1, z: 2 });
    assert.equal(shared.expiryMs, 5000);
    const first = shared.lastWrite();
    hold = true;
    mock.timers.tick(1000);
    let stopped = false;
    const stop = (async () => {
      await shared.stop();
      stopped = true;
    })();
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    assert.equal(stopped, false);
    release();
    await stop;
    assert.notEqual(shared.lastWrite(), first);
  });
});

describe('the line of a first marker that stays', () => {
  it('says whether B still lists it, what its stream and the api said, and when the lease expires', () => {
    const line = goneLine({
      entityId: 'someone',
      waited: 15000,
      roster: { received: '42', li: { quality: 'tracking', shown: 'true' } },
      tasks: [
        { at: -500, ms: 90 },
        { at: 4800, ms: 2300 },
      ],
      gone: undefined,
      entities: [
        { entityId: 'someone', category: 'person', age: 9100 },
        { entityId: 'agent', category: 'agent', age: 200 },
      ],
      lastWrite: { sent: -180, answered: -60 },
      expiryMs: 5000,
    });
    assert.equal(
      line,
      "the first marker gone, after 15000 ms: B's roster still lists it (quality tracking, shown true), data-received 42; " +
        "B's longest task 2300 ms, 4800 ms after the stop (2 long tasks); " +
        "B's stream carried no gone for it; the api holds it among someone (person, pose written 9100 ms before the stop), " +
        "agent (agent, pose written 200 ms before the stop); the check's last write was sent 180 ms and answered 60 ms " +
        'before the stop, so the lease expires about 4940 ms after it',
    );
  });

  it('says when the stream did say gone and the api no longer holds it, and an api it could not read', () => {
    const line = goneLine({
      entityId: 'someone',
      waited: 15000,
      roster: { received: null, li: null },
      tasks: 'page.evaluate: Target page, context or browser has been closed',
      gone: { reason: 'expired', at: 5070 },
      entities: 'GET /live: HTTP 502',
      lastWrite: undefined,
      expiryMs: 5000,
    });
    assert.match(line, /B's roster no longer lists it, data-received none/);
    assert.match(line, /B's long tasks unread: page\.evaluate: Target page/);
    assert.match(line, /B's stream said gone \(expired\) 5070 ms after the stop/);
    assert.match(line, /the api's live entities unread: GET \/live: HTTP 502/);
    assert.match(line, /the check made no write/);
  });

  it('says when B had no long task, and when its longest came before the stop', () => {
    const line = (tasks) =>
      goneLine({
        entityId: 'someone',
        waited: 15000,
        roster: { received: '5', li: null },
        tasks,
        gone: undefined,
        entities: [],
        lastWrite: undefined,
        expiryMs: 5000,
      });
    assert.match(line([]), /data-received 5; B had no long task during the wait; /);
    assert.match(
      line([{ at: -1200, ms: 400 }]),
      /B's longest task 400 ms, 1200 ms before the stop \(1 long task\)/,
    );
  });
});

describe('the wait for the first marker gone', () => {
  it("polls B's roster on a timer, not on B's frames, which a GPU that lags behind can hold back for seconds", async () => {
    const asked = [];
    const page = {
      waitForFunction: async (predicate, arg, options) => void asked.push({ predicate, options }),
    };
    await goneWait(page, 'someone');
    assert.equal(asked.length, 1);
    const [{ predicate, options }] = asked;
    assert.equal(
      predicate,
      `document.querySelector('[data-testid=live-roster] li[data-entity="someone"]') === null`,
    );
    assert.equal(options.polling, 100);
    assert.equal(options.timeout, 15000);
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
