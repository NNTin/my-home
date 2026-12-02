export const PROTOCOL_VERSION = '2026-01-26';

export const DEFAULT_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'media-src data:',
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

export function withPolicy(html, policy = DEFAULT_POLICY) {
  const head = html.search(/<head[^>]*>/i);
  if (head < 0) throw new Error('The view has no <head> to put its policy in');
  const at = head + html.slice(head).indexOf('>') + 1;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy.replaceAll('"', '&quot;')}">`;
  return html.slice(0, at) + meta + html.slice(at);
}

export function createHost({
  send,
  callTool,
  input,
  result,
  context = {},
  hostInfo = { name: 'my-home host page', version: '1' },
}) {
  let nextId = 1;
  let ready;
  const initialized = new Promise((resolve) => {
    ready = resolve;
  });
  const waiting = new Map();
  const host = {
    context: { ...context },
    app: undefined,
    modelContext: [],
    sizes: [],
    calls: [],
    unknown: [],
    initialized,
    onSize: undefined,
    notify(method, params) {
      send({ jsonrpc: '2.0', method, params });
    },
    request(method, params) {
      const id = `host-${nextId++}`;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        send({ jsonrpc: '2.0', id, method, params });
      });
    },
    sendInput(args) {
      host.notify('ui/notifications/tool-input', { arguments: args });
    },
    sendResult(toolResult) {
      host.notify('ui/notifications/tool-result', toolResult);
    },
    setContext(changed) {
      host.context = { ...host.context, ...changed };
      host.notify('ui/notifications/host-context-changed', changed);
    },
    teardown() {
      return host.request('ui/resource-teardown', {});
    },
    capture(request) {
      return host.request('my-home/capture', request);
    },
    get viewerState() {
      return host.modelContext.at(-1)?.structuredContent;
    },
    receive(message) {
      if (!message || message.jsonrpc !== '2.0') return;
      if (message.method === undefined) {
        const pending = waiting.get(message.id);
        if (!pending) return;
        waiting.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      if (message.id === undefined) notified(message.method, message.params);
      else void asked(message.id, message.method, message.params ?? {});
    },
  };

  const notified = (method, params) => {
    if (method === 'ui/notifications/initialized') {
      if (input !== undefined) host.sendInput(input);
      if (result !== undefined) host.sendResult(result);
      ready();
    } else if (method === 'ui/notifications/size-changed') {
      host.sizes.push(params);
      host.onSize?.(params);
    }
  };

  const answers = {
    'ui/initialize'(params) {
      host.app = params;
      return {
        protocolVersion: PROTOCOL_VERSION,
        hostInfo,
        hostCapabilities: { serverTools: {} },
        hostContext: host.context,
      };
    },
    ping: () => ({}),
    async 'tools/call'(params) {
      host.calls.push(params);
      return callTool(params);
    },
    'ui/update-model-context'(params) {
      host.modelContext.push(params);
      return {};
    },
    'ui/request-display-mode'({ mode }) {
      if (
        (host.context.availableDisplayModes ?? []).includes(mode) &&
        mode !== host.context.displayMode
      )
        host.setContext({ displayMode: mode });
      return { mode: host.context.displayMode ?? 'inline' };
    },
  };

  const asked = async (id, method, params) => {
    const answer = answers[method];
    if (!answer) {
      host.unknown.push(method);
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
      return;
    }
    try {
      send({ jsonrpc: '2.0', id, result: await answer(params) });
    } catch (error) {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: error instanceof Error ? error.message : String(error) },
      });
    }
  };

  return host;
}

export function mountHost(container, { html, policy, ...options }) {
  const document = container.ownerDocument;
  const view = document.defaultView;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('title', 'my-home viewer');
  frame.style.border = '0';
  frame.style.width = '100%';
  const size = options.context?.containerDimensions;
  if (size?.height !== undefined) frame.style.height = `${size.height}px`;
  const host = createHost({
    ...options,
    send: (message) => frame.contentWindow?.postMessage(message, '*'),
  });
  host.onSize = ({ height }) => {
    if (size?.height === undefined && typeof height === 'number')
      frame.style.height = `${height}px`;
  };
  const onMessage = (event) => {
    if (event.source === frame.contentWindow) host.receive(event.data);
  };
  view.addEventListener('message', onMessage);
  frame.srcdoc = withPolicy(html, policy);
  container.append(frame);
  return {
    host,
    frame,
    remove() {
      view.removeEventListener('message', onMessage);
      frame.remove();
    },
  };
}
