import { AppBridge } from '@modelcontextprotocol/ext-apps/app-bridge';
import { describe, expect, it, vi } from 'vitest';
import {
  BridgeError,
  createBridge,
  PROTOCOL_VERSION,
  windowPort,
  type BridgeHandlers,
  type Port,
} from './bridge';

type Message = {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
};

function scriptedHost() {
  const sent: Message[] = [];
  let receive: ((message: unknown) => void) | undefined;
  let listening = false;
  const port: Port = {
    post: (message) => sent.push(message as Message),
    listen(handler) {
      receive = handler;
      listening = true;
      return () => {
        listening = false;
      };
    },
  };
  return {
    port,
    sent,
    isListening: () => listening,
    say: (message: unknown) => receive?.(message),
    answer: (result: unknown) =>
      receive?.({ jsonrpc: '2.0', id: sent.findLast((m) => m.id !== undefined)!.id, result }),
    refuse: (code: number, message: string) =>
      receive?.({
        jsonrpc: '2.0',
        id: sent.findLast((m) => m.id !== undefined)!.id,
        error: { code, message },
      }),
    notify: (method: string, params: unknown) => receive?.({ jsonrpc: '2.0', method, params }),
  };
}

const APP = { name: 'my-home viewer', version: '1' };
const INITIALIZED = {
  protocolVersion: PROTOCOL_VERSION,
  hostInfo: { name: 'a host', version: '3.1' },
  hostCapabilities: { serverTools: {} },
  hostContext: {
    theme: 'dark',
    displayMode: 'inline',
    availableDisplayModes: ['inline', 'fullscreen'],
    containerDimensions: { width: 400, maxHeight: 600 },
    platform: 'mobile',
    deviceCapabilities: { touch: true },
    safeAreaInsets: { top: 0, right: 0, bottom: 34, left: 0 },
  },
};

async function connected(handlers: BridgeHandlers = {}) {
  const host = scriptedHost();
  const bridge = createBridge(host.port, handlers);
  const connecting = bridge.connect(APP);
  host.answer(INITIALIZED);
  return { host, bridge, initialized: await connecting };
}

describe('the bridge against a scripted host', () => {
  it('shakes hands: ui/initialize, the host context, then initialized', async () => {
    const { host, initialized } = await connected();
    expect(host.sent[0]).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'ui/initialize',
      params: {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: APP,
        appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
      },
    });
    expect(host.sent[1]).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/initialized',
      params: {},
    });
    expect(initialized).toMatchObject({
      name: 'a host',
      version: '3.1',
      protocolVersion: PROTOCOL_VERSION,
      serverTools: true,
      context: { theme: 'dark', platform: 'mobile', deviceCapabilities: { touch: true } },
    });
  });

  it('takes a host that says nothing of itself, and one whose context it does not understand', async () => {
    const host = scriptedHost();
    const bridge = createBridge(host.port);
    const connecting = bridge.connect(APP);
    host.answer({ hostContext: { theme: 'sepia', platform: 'watch', displayMode: 'inline' } });
    expect(await connecting).toEqual({
      name: 'unknown',
      version: '',
      protocolVersion: '',
      serverTools: false,
      context: { displayMode: 'inline' },
    });
  });

  it('hands on the input before the result, a result with an error, and a cancelled call', async () => {
    const seen: unknown[] = [];
    const { host } = await connected({
      toolInput: (input) => seen.push(['input', input]),
      toolResult: (result) => seen.push(['result', result.isError ?? false, result.content]),
      toolCancelled: (reason) => seen.push(['cancelled', reason]),
    });
    host.notify('ui/notifications/tool-input', { arguments: { roomId: 'kitchen' } });
    host.notify('ui/notifications/tool-result', {
      content: [{ type: 'text', text: '{"code":"not-found","message":"No such room"}' }],
      isError: true,
    });
    host.notify('ui/notifications/tool-cancelled', { reason: 'the person stopped it' });
    host.notify('ui/notifications/tool-cancelled', {});
    host.notify('ui/notifications/tool-input', {});
    host.notify('ui/notifications/tool-input-partial', { arguments: { roomId: 'kit' } });
    host.notify('ui/notifications/something-new', { anything: true });
    expect(seen).toEqual([
      ['input', { roomId: 'kitchen' }],
      ['result', true, [{ type: 'text', text: '{"code":"not-found","message":"No such room"}' }]],
      ['cancelled', 'the person stopped it'],
      ['cancelled', undefined],
      ['input', {}],
    ]);
  });

  it('merges a changed host context into the one it has', async () => {
    const contexts: unknown[] = [];
    const { host } = await connected({ hostContext: (context) => contexts.push(context) });
    host.notify('ui/notifications/host-context-changed', { displayMode: 'fullscreen' });
    host.notify('ui/notifications/host-context-changed', { theme: 'light' });
    expect(contexts).toHaveLength(2);
    expect(contexts[0]).toMatchObject({ theme: 'dark', displayMode: 'fullscreen' });
    expect(contexts[1]).toMatchObject({
      theme: 'light',
      displayMode: 'fullscreen',
      platform: 'mobile',
    });
  });

  it('calls a tool of the server through the host, and says so when the host refuses', async () => {
    const { host, bridge } = await connected();
    const calling = bridge.callTool('get_viewer_scene', { homeId: 'home' });
    expect(host.sent.at(-1)).toMatchObject({
      method: 'tools/call',
      params: { name: 'get_viewer_scene', arguments: { homeId: 'home' } },
    });
    host.answer({ content: [{ type: 'text', text: '{}' }], structuredContent: { contract: 1 } });
    expect((await calling).structuredContent).toEqual({ contract: 1 });

    const refused = bridge.callTool('get_viewer_scene', {});
    host.refuse(-32000, 'The grant was revoked');
    await expect(refused).rejects.toBeInstanceOf(BridgeError);
    await expect(refused).rejects.toMatchObject({
      message: 'The grant was revoked',
      code: -32000,
    });
  });

  it('tells the model one line, asks for a display mode, and states its size', async () => {
    const { host, bridge } = await connected();
    const updating = bridge.updateModelContext('The viewer shows the Kitchen (souterrain-kitchen)');
    expect(host.sent.at(-1)).toMatchObject({
      method: 'ui/update-model-context',
      params: {
        content: [{ type: 'text', text: 'The viewer shows the Kitchen (souterrain-kitchen)' }],
      },
    });
    host.answer({});
    await updating;

    const asking = bridge.requestDisplayMode('fullscreen');
    expect(host.sent.at(-1)).toMatchObject({
      method: 'ui/request-display-mode',
      params: { mode: 'fullscreen' },
    });
    host.answer({ mode: 'fullscreen' });
    expect(await asking).toBe('fullscreen');
    const declined = bridge.requestDisplayMode('fullscreen');
    host.answer({});
    expect(await declined).toBe('inline');

    bridge.sizeChanged(400, 320);
    expect(host.sent.at(-1)).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { width: 400, height: 320 },
    });
  });

  it('answers a teardown and a ping, and refuses a request it does not know', async () => {
    const teardown = vi.fn();
    const { host } = await connected({ teardown });
    host.say({ jsonrpc: '2.0', id: 'h1', method: 'ui/resource-teardown', params: {} });
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(host.sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 'h1', result: {} });
    host.say({ jsonrpc: '2.0', id: 'h2', method: 'ping' });
    expect(host.sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 'h2', result: {} });
    host.say({ jsonrpc: '2.0', id: 'h3', method: 'sampling/createMessage', params: {} });
    expect(host.sent.at(-1)).toMatchObject({ id: 'h3', error: { code: -32601 } });
  });

  it('answers a capture the host asks for, and refuses a bad request, a failure and a view without a picture', async () => {
    const captured = {
      mimeType: 'image/jpeg' as const,
      data: 'AAAA',
      width: 640,
      height: 480,
      camera: {
        position: [1, 2, 3] as [number, number, number],
        target: [0, 0, 0] as [number, number, number],
        fov: 20,
      },
    };
    const capture = vi
      .fn()
      .mockResolvedValueOnce(captured)
      .mockRejectedValueOnce(new Error('The canvas gave no picture'));
    const { host } = await connected({ capture });
    const ask = (id: string, params: unknown) =>
      host.say({ jsonrpc: '2.0', id, method: 'my-home/capture', params });
    ask('c1', { width: 640, height: 480 });
    await vi.waitFor(() =>
      expect(host.sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 'c1', result: captured }),
    );
    expect(capture).toHaveBeenCalledWith({ width: 640, height: 480 });
    ask('c2', {
      width: 640,
      height: 480,
      camera: { position: [1, 2, 3], target: [0, 0, 0], fov: 20 },
    });
    await vi.waitFor(() =>
      expect(host.sent.at(-1)).toMatchObject({
        id: 'c2',
        error: { code: -32000, message: 'The canvas gave no picture' },
      }),
    );
    for (const bad of [
      { width: 5000, height: 480 },
      { width: 640 },
      { width: 640, height: 480, camera: { fov: 20 } },
      { width: 640, height: 480, url: 'x' },
    ]) {
      ask('c3', bad);
      await vi.waitFor(() =>
        expect(host.sent.at(-1)).toMatchObject({ id: 'c3', error: { code: -32602 } }),
      );
    }
    expect(capture).toHaveBeenCalledTimes(2);

    const without = await connected();
    without.host.say({
      jsonrpc: '2.0',
      id: 'c4',
      method: 'my-home/capture',
      params: { width: 640, height: 480 },
    });
    await vi.waitFor(() =>
      expect(without.host.sent.at(-1)).toMatchObject({ id: 'c4', error: { code: -32000 } }),
    );
  });

  it('sends the model its structure beside the line, when there is one', async () => {
    const { host, bridge } = await connected();
    const updating = bridge.updateModelContext('The viewer shows the Kitchen.', {
      roomId: 'kitchen',
    });
    expect(host.sent.at(-1)).toMatchObject({
      method: 'ui/update-model-context',
      params: {
        content: [{ type: 'text', text: 'The viewer shows the Kitchen.' }],
        structuredContent: { roomId: 'kitchen' },
      },
    });
    host.answer({});
    await updating;
  });

  it('ignores what is no message for it, and an answer nobody waits for', async () => {
    const { host } = await connected();
    const before = host.sent.length;
    for (const noise of [undefined, null, 'text', 42, { type: 'webpackOk' }, { jsonrpc: '1.0' }])
      host.say(noise);
    host.say({ jsonrpc: '2.0', id: 999, result: {} });
    expect(host.sent).toHaveLength(before);
  });

  it('closed, it stops listening, fails what waits and sends nothing more', async () => {
    const toolInput = vi.fn();
    const { host, bridge } = await connected({ toolInput });
    const waiting = bridge.callTool('get_viewer_scene', {});
    bridge.close();
    await expect(waiting).rejects.toThrow('closed');
    expect(host.isListening()).toBe(false);
    const before = host.sent.length;
    bridge.sizeChanged(1, 1);
    await expect(bridge.callTool('get_viewer_scene', {})).rejects.toThrow('closed');
    expect(host.sent).toHaveLength(before);
    bridge.close();
  });
});

describe('the port of a window', () => {
  it('posts to the parent and hears only the parent', () => {
    const posted: unknown[] = [];
    const parent = { postMessage: (message: unknown) => posted.push(message) };
    const listeners = new Set<(event: MessageEvent) => void>();
    const view = {
      parent,
      addEventListener: (_: string, listener: (event: MessageEvent) => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: (event: MessageEvent) => void) =>
        listeners.delete(listener),
    } as unknown as Window;
    const port = windowPort(view);
    port.post({ hello: 1 });
    expect(posted).toEqual([{ hello: 1 }]);
    const heard: unknown[] = [];
    const stop = port.listen((message) => heard.push(message));
    for (const listener of listeners) {
      listener({ source: parent, data: 'from the host' } as unknown as MessageEvent);
      listener({ source: {}, data: 'from another frame' } as unknown as MessageEvent);
    }
    expect(heard).toEqual(['from the host']);
    stop();
    expect(listeners.size).toBe(0);
  });
});

describe('the bridge against the official host side (AppBridge of @modelcontextprotocol/ext-apps)', () => {
  function pair() {
    let toView: ((message: unknown) => void) | undefined;
    const transport = {
      onmessage: undefined as ((message: never) => void) | undefined,
      onclose: undefined as (() => void) | undefined,
      onerror: undefined as ((error: Error) => void) | undefined,
      start: () => Promise.resolve(),
      close: () => Promise.resolve(),
      send(message: unknown) {
        queueMicrotask(() => toView?.(structuredClone(message)));
        return Promise.resolve();
      },
    };
    const port: Port = {
      post: (message) =>
        queueMicrotask(() => transport.onmessage?.(structuredClone(message) as never)),
      listen(receive) {
        toView = receive;
        return () => {
          toView = undefined;
        };
      },
    };
    return { transport, port };
  }

  const until = (condition: () => boolean) => vi.waitFor(() => expect(condition()).toBe(true));

  it('initializes, gets input and result, calls a tool, updates the model, resizes and tears down', async () => {
    const { transport, port } = pair();
    const host = new AppBridge(
      null,
      { name: 'official-host', version: '2.0.4' },
      { serverTools: {} },
      {
        hostContext: {
          theme: 'light',
          displayMode: 'inline',
          availableDisplayModes: ['inline', 'fullscreen'],
          platform: 'web',
        },
      },
    );
    const seen = {
      initialized: false,
      sizes: [] as unknown[],
      context: [] as unknown[],
      modes: [] as unknown[],
      calls: [] as unknown[],
    };
    host.oninitialized = () => {
      seen.initialized = true;
    };
    host.onsizechange = (size) => seen.sizes.push(size);
    host.onupdatemodelcontext = (params) => {
      seen.context.push(params);
      return Promise.resolve({});
    };
    host.onrequestdisplaymode = (params) => {
      seen.modes.push(params);
      return Promise.resolve({ mode: params.mode });
    };
    host.oncalltool = (params) => {
      seen.calls.push(params);
      return Promise.resolve({
        content: [{ type: 'text', text: '{"contract":1}' }],
        structuredContent: { contract: 1 },
      });
    };
    await host.connect(transport as never);

    const got = { input: [] as unknown[], result: [] as unknown[], context: [] as unknown[] };
    const teardown = vi.fn();
    const bridge = createBridge(port, {
      toolInput: (input) => got.input.push(input),
      toolResult: (result) => got.result.push(result.structuredContent),
      hostContext: (context) => got.context.push(context.displayMode),
      teardown,
    });

    const initialized = await bridge.connect(APP);
    expect(initialized).toMatchObject({
      name: 'official-host',
      version: '2.0.4',
      serverTools: true,
      context: { theme: 'light', displayMode: 'inline', platform: 'web' },
    });
    await until(() => seen.initialized);
    expect(host.getAppVersion()).toEqual(APP);
    expect(host.getAppCapabilities()).toEqual({ availableDisplayModes: ['inline', 'fullscreen'] });

    await host.sendToolInput({ arguments: { roomId: 'souterrain-kitchen' } });
    await host.sendToolResult({
      content: [{ type: 'text', text: 'The viewer shows the Kitchen.' }],
      structuredContent: { focus: 'souterrain-kitchen' },
    });
    await until(() => got.result.length === 1);
    expect(got.input).toEqual([{ roomId: 'souterrain-kitchen' }]);
    expect(got.result).toEqual([{ focus: 'souterrain-kitchen' }]);

    const scene = await bridge.callTool('get_viewer_scene', {});
    expect(scene.structuredContent).toEqual({ contract: 1 });
    expect(seen.calls).toEqual([{ name: 'get_viewer_scene', arguments: {} }]);

    await bridge.updateModelContext('The viewer shows the Kitchen (souterrain-kitchen)');
    expect(seen.context).toEqual([
      { content: [{ type: 'text', text: 'The viewer shows the Kitchen (souterrain-kitchen)' }] },
    ]);

    expect(await bridge.requestDisplayMode('fullscreen')).toBe('fullscreen');
    expect(seen.modes).toEqual([{ mode: 'fullscreen' }]);
    await host.sendHostContextChange({ displayMode: 'fullscreen' });
    await until(() => got.context.length === 1);
    expect(got.context).toEqual(['fullscreen']);

    bridge.sizeChanged(640, 480);
    await until(() => seen.sizes.length === 1);
    expect(seen.sizes).toEqual([{ width: 640, height: 480 }]);

    expect(await host.teardownResource({})).toEqual({});
    expect(teardown).toHaveBeenCalledTimes(1);
    bridge.close();
    await host.close();
  });
});
