import {
  CAPTURE_METHOD,
  CaptureRequest,
  HostContext,
  HostDisplayMode,
  HostInitialized,
  HostMessage,
  HostToolCancelled,
  HostToolInput,
  HostToolResult,
  UI_PROTOCOL_VERSION,
  type Captured,
  type DisplayMode,
} from '@my-home/shared/viewer';
import { createScope } from '../scope/scope';

export const PROTOCOL_VERSION = UI_PROTOCOL_VERSION;

export interface Host {
  name: string;
  version: string;
  protocolVersion: string;
  serverTools: boolean;
  context: HostContext;
}

export type ToolResult = HostToolResult;

export class BridgeError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}

export interface Port {
  post(message: unknown): void;
  listen(receive: (message: unknown) => void): () => void;
}

export function windowPort(view: Window): Port {
  const host = view.parent;
  return {
    post: (message) => host.postMessage(message, '*'),
    listen(receive) {
      const onMessage = (event: MessageEvent) => {
        if (event.source === host) receive(event.data);
      };
      view.addEventListener('message', onMessage);
      return () => view.removeEventListener('message', onMessage);
    },
  };
}

export interface BridgeHandlers {
  toolInput?(input: Record<string, unknown>): void;
  toolResult?(result: ToolResult): void;
  toolCancelled?(reason: string | undefined): void;
  hostContext?(context: HostContext): void;
  teardown?(): void;
  capture?(request: CaptureRequest): Promise<Captured>;
}

export interface Bridge {
  connect(app: { name: string; version: string }): Promise<Host>;
  callTool(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  updateModelContext(text: string, structured?: Record<string, unknown>): Promise<void>;
  requestDisplayMode(mode: DisplayMode): Promise<DisplayMode>;
  sizeChanged(width: number, height: number): void;
  close(): void;
}

const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const FAILED = -32000;
const CLOSED = 'The connection to the host is closed';

export function createBridge(port: Port, handlers: BridgeHandlers = {}): Bridge {
  let nextId = 1;
  const life = createScope();
  let context: HostContext = {};
  const waiting = new Map<
    string | number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();

  const request = (method: string, params: unknown) =>
    new Promise<unknown>((resolve, reject) => {
      if (life.ended) {
        reject(new BridgeError(CLOSED));
        return;
      }
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      port.post({ jsonrpc: '2.0', id, method, params });
    });
  const notify = (method: string, params: unknown) => {
    if (!life.ended) port.post({ jsonrpc: '2.0', method, params });
  };
  const answer = (id: string | number, result: unknown) =>
    port.post({ jsonrpc: '2.0', id, result });

  const notified = (method: string, params: unknown) => {
    switch (method) {
      case 'ui/notifications/tool-input': {
        const input = HostToolInput.safeParse(params);
        if (input.success) handlers.toolInput?.(input.data.arguments ?? {});
        return;
      }
      case 'ui/notifications/tool-result': {
        const result = HostToolResult.safeParse(params);
        if (result.success) handlers.toolResult?.(result.data);
        return;
      }
      case 'ui/notifications/tool-cancelled': {
        const cancelled = HostToolCancelled.safeParse(params);
        handlers.toolCancelled?.(cancelled.success ? cancelled.data.reason : undefined);
        return;
      }
      case 'ui/notifications/host-context-changed': {
        const changed = HostContext.safeParse(params);
        if (!changed.success) return;
        const defined = Object.fromEntries(
          Object.entries(changed.data).filter(([, value]) => value !== undefined),
        );
        context = { ...context, ...defined };
        handlers.hostContext?.(context);
        return;
      }
    }
  };

  const refuse = (id: string | number, code: number, message: string) =>
    port.post({ jsonrpc: '2.0', id, error: { code, message } });

  const capture = async (id: string | number, params: unknown) => {
    const request = CaptureRequest.safeParse(params);
    if (!request.success || !handlers.capture) {
      refuse(
        id,
        request.success ? FAILED : INVALID_PARAMS,
        request.success ? 'The view has no picture to capture' : 'Invalid capture request',
      );
      return;
    }
    let captured: Captured;
    try {
      captured = await handlers.capture(request.data);
    } catch (error) {
      if (!life.ended) refuse(id, FAILED, error instanceof Error ? error.message : 'Failed');
      return;
    }
    if (!life.ended) answer(id, captured);
  };

  const asked = (id: string | number, method: string, params: unknown) => {
    if (method === 'ui/resource-teardown') {
      handlers.teardown?.();
      answer(id, {});
    } else if (method === 'ping') answer(id, {});
    else if (method === CAPTURE_METHOD) void capture(id, params);
    else
      port.post({
        jsonrpc: '2.0',
        id,
        error: { code: METHOD_NOT_FOUND, message: `Method not found: ${method}` },
      });
  };

  const stop = port.listen((data) => {
    const parsed = HostMessage.safeParse(data);
    if (!parsed.success || life.ended) return;
    const { id, method, params, result, error } = parsed.data;
    if (method !== undefined) {
      if (id === undefined) notified(method, params);
      else asked(id, method, params);
      return;
    }
    if (id === undefined) return;
    const pending = waiting.get(id);
    if (!pending) return;
    waiting.delete(id);
    if (error) pending.reject(new BridgeError(error.message ?? 'The host refused', error.code));
    else pending.resolve(result);
  });

  return {
    async connect(app) {
      const result = HostInitialized.parse(
        await request('ui/initialize', {
          protocolVersion: PROTOCOL_VERSION,
          appInfo: app,
          appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
        }),
      );
      context = result.hostContext ?? {};
      notify('ui/notifications/initialized', {});
      return {
        name: result.hostInfo?.name ?? 'unknown',
        version: result.hostInfo?.version ?? '',
        protocolVersion: result.protocolVersion ?? '',
        serverTools: result.hostCapabilities?.['serverTools'] !== undefined,
        context,
      };
    },
    async callTool(name, args) {
      return HostToolResult.parse(await request('tools/call', { name, arguments: args }));
    },
    async updateModelContext(text, structured) {
      await request('ui/update-model-context', {
        content: [{ type: 'text', text }],
        ...(structured && { structuredContent: structured }),
      });
    },
    async requestDisplayMode(mode) {
      const result = HostDisplayMode.safeParse(await request('ui/request-display-mode', { mode }));
      return result.success ? result.data.mode : (context.displayMode ?? 'inline');
    },
    sizeChanged(width, height) {
      notify('ui/notifications/size-changed', { width, height });
    },
    close() {
      if (life.ended) return;
      life.end();
      stop();
      for (const pending of waiting.values()) pending.reject(new BridgeError(CLOSED));
      waiting.clear();
    },
  };
}
