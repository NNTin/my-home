import { afterEach, describe, expect, it, vi } from 'vitest';
import { nativePort, watchNative } from './port';

const OWN = 'https://home-staging.nntin.xyz';
let stop: (() => void) | undefined;

const arrive = (origin: string, ports: MessagePort[], data: unknown = '') =>
  window.dispatchEvent(new MessageEvent('message', { origin, ports, data }));

const state = () => document.documentElement.getAttribute('data-app-native');

afterEach(() => {
  stop?.();
  stop = undefined;
});

describe("the page's end of the native channel", () => {
  it('publishes absent until the app hands over a port', () => {
    stop = watchNative(OWN);
    expect(state()).toBe('absent');
    expect(nativePort.post('x')).toBe(false);
  });

  it('takes one port from its own origin or the app, and is bound by the first text', async () => {
    stop = watchNative(OWN);
    const { port1, port2 } = new MessageChannel();
    arrive(OWN, [port2]);
    expect(state()).toBe('binding');
    expect(nativePort.arrival()).toEqual({ origin: OWN, source: 'none', data: '', ports: 1 });
    const heard: string[] = [];
    nativePort.onText((text) => heard.push(text));
    port1.postMessage('{"protocol":1,"event":"hello"}');
    await vi.waitFor(() => expect(state()).toBe('bound'));
    expect(heard).toEqual(['{"protocol":1,"event":"hello"}']);
    port1.close();
  });

  it('refuses a port from another origin, two ports, and a second channel', () => {
    stop = watchNative(OWN);
    const a = new MessageChannel();
    const b = new MessageChannel();
    arrive('https://example.org', [a.port2]);
    expect(state()).toBe('absent');
    arrive(OWN, [a.port2, b.port2]);
    expect(state()).toBe('absent');
    arrive('android-app://xyz.nntin.myhome.staging', [a.port2]);
    expect(state()).toBe('binding');
    arrive(OWN, [b.port2]);
    expect(nativePort.arrival()?.origin).toBe('android-app://xyz.nntin.myhome.staging');
  });

  it('is lost when a request went unanswered, and bound again by an answer', async () => {
    stop = watchNative(OWN);
    const { port1, port2 } = new MessageChannel();
    arrive(OWN, [port2]);
    nativePort.lost();
    expect(state()).toBe('lost');
    port1.postMessage('{}');
    await vi.waitFor(() => expect(state()).toBe('bound'));
    port1.close();
  });

  it('publishes nothing once it stops watching', () => {
    stop = watchNative(OWN);
    stop();
    stop = undefined;
    expect(state()).toBeNull();
    expect(nativePort.state()).toBe('absent');
  });
});
