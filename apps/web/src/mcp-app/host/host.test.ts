import { describe, expect, it, vi } from 'vitest';
import { createBridge, type Port } from '../bridge';
import { createViewer, SCENE_TOOL } from '../controller';
import { createHost, DEFAULT_POLICY, mountHost, withPolicy, type HostOptions } from './host.js';

function connected(options: HostOptions) {
  let toView: ((message: unknown) => void) | undefined;
  const host = createHost({
    ...options,
    send: (message) => queueMicrotask(() => toView?.(structuredClone(message))),
  });
  const port: Port = {
    post: (message) => queueMicrotask(() => host.receive(structuredClone(message))),
    listen(receive) {
      toView = receive;
      return () => {
        toView = undefined;
      };
    },
  };
  return { host, port };
}

describe('the host page plays a host for the view', () => {
  it('answers the handshake, then sends the input and the result it was given', async () => {
    const { host, port } = connected({
      callTool: () => Promise.resolve({}),
      input: { roomId: 'souterrain-kitchen' },
      result: { content: [{ type: 'text', text: 'shown' }] },
      context: { theme: 'light', displayMode: 'inline', platform: 'web' },
    });
    const seen: unknown[] = [];
    const bridge = createBridge(port, {
      toolInput: (input) => seen.push(input),
      toolResult: (result) => seen.push(result.content),
    });
    const initialized = await bridge.connect({ name: 'view', version: '1' });
    expect(initialized).toMatchObject({
      name: 'my-home host page',
      serverTools: true,
      context: { theme: 'light', displayMode: 'inline', platform: 'web' },
    });
    await host.initialized;
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen).toEqual([{ roomId: 'souterrain-kitchen' }, [{ type: 'text', text: 'shown' }]]);
    expect(host.app).toMatchObject({ appInfo: { name: 'view', version: '1' } });
  });

  it("passes the view's tool call on, and a failure of it back as an error", async () => {
    const callTool = vi
      .fn<HostOptions['callTool']>()
      .mockResolvedValueOnce({ structuredContent: { contract: 1 } })
      .mockRejectedValueOnce(new Error('HTTP 401'));
    const { host, port } = connected({ callTool });
    const bridge = createBridge(port);
    await bridge.connect({ name: 'view', version: '1' });
    expect((await bridge.callTool(SCENE_TOOL, {})).structuredContent).toEqual({ contract: 1 });
    await expect(bridge.callTool(SCENE_TOOL, {})).rejects.toThrow('HTTP 401');
    expect(host.calls).toEqual([
      { name: SCENE_TOOL, arguments: {} },
      { name: SCENE_TOOL, arguments: {} },
    ]);
  });

  it('records what the view tells the model and its size, changes the display mode, tears down', async () => {
    const { host, port } = connected({
      callTool: () => Promise.resolve({}),
      context: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] },
    });
    const modes: unknown[] = [];
    const teardown = vi.fn();
    const bridge = createBridge(port, {
      hostContext: (context) => modes.push(context.displayMode),
      teardown,
    });
    await bridge.connect({ name: 'view', version: '1' });
    await bridge.updateModelContext('The viewer shows the Kitchen (souterrain-kitchen).');
    expect(host.modelContext).toEqual([
      { content: [{ type: 'text', text: 'The viewer shows the Kitchen (souterrain-kitchen).' }] },
    ]);
    expect(await bridge.requestDisplayMode('fullscreen')).toBe('fullscreen');
    await vi.waitFor(() => expect(modes).toEqual(['fullscreen']));
    expect(await bridge.requestDisplayMode('pip')).toBe('fullscreen');
    bridge.sizeChanged(400, 300);
    await vi.waitFor(() => expect(host.sizes).toEqual([{ width: 400, height: 300 }]));
    expect(await host.teardown()).toEqual({});
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(host.unknown).toEqual([]);
  });

  it("asks the view for a capture, and reads the view's last state for the model", async () => {
    const { host, port } = connected({ callTool: () => Promise.resolve({}) });
    const captured = {
      mimeType: 'image/jpeg' as const,
      data: 'QUJD',
      width: 640,
      height: 480,
      camera: {
        position: [1, 2, 3] as [number, number, number],
        target: [0, 0, 0] as [number, number, number],
        fov: 20,
      },
    };
    const bridge = createBridge(port, { capture: () => Promise.resolve(captured) });
    await bridge.connect({ name: 'view', version: '1' });
    expect(host.viewerState).toBeUndefined();
    await bridge.updateModelContext('The viewer shows the Kitchen.', {
      roomId: 'souterrain-kitchen',
      selected: null,
      camera: captured.camera,
    });
    expect(host.viewerState).toEqual({
      roomId: 'souterrain-kitchen',
      selected: null,
      camera: captured.camera,
    });
    expect(await host.capture({ width: 640, height: 480 })).toEqual(captured);
    await expect(host.capture({ width: 5000, height: 480 })).rejects.toThrow('Invalid capture');
  });

  it('drives the whole view: the scene is asked for through it', async () => {
    const callTool = vi.fn<HostOptions['callTool']>().mockResolvedValue({
      content: [{ type: 'text', text: '{"code":"not-found","message":"Home x not found"}' }],
      isError: true,
    });
    const { host, port } = connected({ callTool, input: { homeId: 'x' } });
    const viewer = createViewer((handlers) => createBridge(port, handlers));
    await viewer.start();
    await vi.waitFor(() =>
      expect(viewer.getState()).toMatchObject({ phase: 'problem', message: 'Home x not found' }),
    );
    expect(host.calls.at(-1)).toEqual({ name: SCENE_TOOL, arguments: { homeId: 'x' } });
    viewer.dispose();
  });
});

describe('the frame the host page puts the view in', () => {
  const html = '<!doctype html><html><head><title>v</title></head><body></body></html>';

  it('gets the policy of a resource that declares nothing, first in its head', () => {
    const framed = withPolicy(html);
    expect(framed).toContain(
      `<head><meta http-equiv="Content-Security-Policy" content="${DEFAULT_POLICY}"><title>`,
    );
    expect(DEFAULT_POLICY).toContain("default-src 'none'");
    expect(DEFAULT_POLICY).toContain("connect-src 'none'");
    expect(DEFAULT_POLICY).not.toMatch(/https?:|\*|unsafe-eval|blob:/);
    expect(() => withPolicy('<p>no head</p>')).toThrow('no <head>');
  });

  it('is sandboxed on an origin of its own, and hears only its own frame', () => {
    const mounted = mountHost(document.body, {
      html,
      callTool: () => Promise.resolve({}),
      context: { containerDimensions: { height: 480 } },
    });
    expect(mounted.frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(mounted.frame.srcdoc).toBe(withPolicy(html));
    expect(mounted.frame.style.height).toBe('480px');
    const receive = vi.spyOn(mounted.host, 'receive');
    window.dispatchEvent(new MessageEvent('message', { data: { jsonrpc: '2.0' }, source: window }));
    expect(receive).not.toHaveBeenCalled();
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: 9 } },
        source: mounted.frame.contentWindow,
      }),
    );
    expect(receive).toHaveBeenCalledTimes(1);
    expect(mounted.frame.style.height).toBe('480px');
    mounted.remove();
    expect(document.querySelector('iframe')).toBeNull();
  });
});
