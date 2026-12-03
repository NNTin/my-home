import { AppInfo, EchoResult } from '@my-home/shared/android';
import { describe, expect, it } from 'vitest';
import { createScope } from '../scope/scope';
import { NativeFailure, nativeClient, type Port } from './client';

const ids = () => {
  let n = 0;
  return () => `5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e${String(n++).padStart(2, '0')}`;
};

function fakePort(answer?: (request: { id: string; method: string }) => unknown) {
  const listeners = new Set<(text: string) => void>();
  const sent: { id: string; method: string; pageInstanceId: string; params: unknown }[] = [];
  let lost = 0;
  const port: Port = {
    post(text) {
      const request = JSON.parse(text);
      sent.push(request);
      const reply = answer?.(request);
      if (reply !== undefined)
        queueMicrotask(() => listeners.forEach((listener) => listener(JSON.stringify(reply))));
      return true;
    },
    lost: () => void lost++,
    onText(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { port, sent, lost: () => lost, say: (text: string) => listeners.forEach((l) => l(text)) };
}

describe('the native client', () => {
  it('sends a versioned request and gives the validated result', async () => {
    const result = { length: 8, sha256: 'a'.repeat(64) };
    const fake = fakePort(({ id }) => ({ protocol: 1, id, ok: true, result }));
    const app = nativeClient(fake.port, createScope(), ids());
    await expect(app.request('measure.echo', { payload: 'aGVsbG8=' }, EchoResult)).resolves.toEqual(
      result,
    );
    expect(fake.sent[0]).toMatchObject({ protocol: 1, method: 'measure.echo' });
    expect(fake.sent[0]!.pageInstanceId).not.toBe(fake.sent[0]!.id);
  });

  it("rejects with the app's error code", async () => {
    const fake = fakePort(({ id }) => ({
      protocol: 1,
      id,
      ok: false,
      error: { code: 'unsupported', message: 'no such method' },
    }));
    const app = nativeClient(fake.port, createScope(), ids());
    await expect(app.request('app.info', {}, AppInfo)).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('rejects a result of another shape, and ignores text that is no answer', async () => {
    const fake = fakePort(({ id }) => ({ protocol: 1, id, ok: true, result: { length: 'eight' } }));
    const app = nativeClient(fake.port, createScope(), ids());
    fake.say('not json');
    fake.say('{"protocol":1,"event":"hello"}');
    await expect(app.request('measure.echo', { payload: '' }, EchoResult)).rejects.toBeInstanceOf(
      NativeFailure,
    );
  });

  it('marks the channel lost when no answer comes', async () => {
    const fake = fakePort();
    const app = nativeClient(fake.port, createScope(), ids());
    await expect(app.request('app.info', {}, AppInfo, 5)).rejects.toMatchObject({
      code: 'channel-lost',
    });
    expect(fake.lost()).toBe(1);
  });

  it('fails at once without a channel', async () => {
    const app = nativeClient({ ...fakePort().port, post: () => false }, createScope(), ids());
    await expect(app.request('app.info', {}, AppInfo)).rejects.toMatchObject({
      code: 'channel-lost',
    });
  });
});
