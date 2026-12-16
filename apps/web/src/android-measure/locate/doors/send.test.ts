import type { LiveDoorObservation } from '@my-home/shared/live';
import { describe, expect, it, vi } from 'vitest';
import { doorSender } from './send';

function deferred() {
  let settle!: (ok: boolean) => void;
  const promise = new Promise<void>((resolve, reject) => {
    settle = (ok) => (ok ? resolve() : reject(new Error('offline')));
  });
  return { promise, settle };
}

describe('doorSender', () => {
  it('keeps one request in flight and sends the newest angle of each door', async () => {
    const calls: [string, LiveDoorObservation, ReturnType<typeof deferred>][] = [];
    const failed: string[] = [];
    const sender = doorSender(
      'home',
      (id) => failed.push(id),
      (homeId, openingId, body) => {
        expect(homeId).toBe('home');
        const call = deferred();
        calls.push([openingId, body, call]);
        return call.promise;
      },
    );
    const call = (index: number) => {
      const made = calls[index];
      if (!made) throw new Error(`no call ${index}`);
      return made;
    };
    sender.send({ openingId: 'a', angle: 10, confidence: 0.9 });
    sender.send({ openingId: 'a', angle: 20, confidence: 0.9 });
    sender.send({ openingId: 'b', angle: 5, confidence: 0.8 });
    sender.send({ openingId: 'a', angle: 30, confidence: 0.7 });
    expect(calls.map(([id, body]) => [id, body.angle])).toEqual([['a', 10]]);
    call(0)[2].settle(true);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(call(1).slice(0, 2)).toEqual(['a', { angle: 30, confidence: 0.7 }]);
    call(1)[2].settle(false);
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(call(2).slice(0, 2)).toEqual(['b', { angle: 5, confidence: 0.8 }]);
    expect(failed).toEqual(['a']);
    sender.stop();
    sender.send({ openingId: 'c', angle: 1, confidence: 1 });
    call(2)[2].settle(true);
    await vi.waitFor(() => expect(sender.sent).toBe(2));
    expect(calls).toHaveLength(3);
    expect(sender.failed).toBe(1);
  });
});
