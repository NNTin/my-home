import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VIEWER_TYPE = 'text/html;profile=mcp-app';
export const HOST_FILE = fileURLToPath(
  new URL('../../../../apps/web/src/mcp-app/host/host.js', import.meta.url),
);

export const hostSource = (file = HOST_FILE) => readFileSync(file, 'utf8');

export function mcpClient(base, key, fetcher = fetch) {
  let id = 0;
  const rpc = async (method, params = {}) => {
    const response = await fetcher(new URL('/api/mcp', base), {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
    const message = await response.json();
    if (message.error) throw new Error(`${method}: ${message.error.message}`);
    return message.result;
  };
  return { rpc, callTool: (call) => rpc('tools/call', call) };
}

export async function readApp(client, roomName) {
  const { tools } = await client.rpc('tools/list');
  const show = tools.find((tool) => tool._meta?.ui?.resourceUri !== undefined);
  if (!show) throw new Error('no tool of this environment names a UI resource: is the MCP App on?');
  const uri = show._meta.ui.resourceUri;
  const appOnly = tools
    .filter((tool) => (tool._meta?.ui?.visibility ?? []).join() === 'app')
    .map((tool) => tool.name);
  const read = await client.rpc('resources/read', { uri });
  const resource = read.contents?.[0] ?? {};
  const whole = await client.callTool({ name: show.name, arguments: {} });
  const rooms = whole.structuredContent?.rooms ?? [];
  const room =
    roomName === undefined
      ? undefined
      : rooms.find((r) => r.name.toLowerCase() === roomName.toLowerCase() || r.id === roomName);
  if (roomName !== undefined && !room)
    throw new Error(
      `no room "${roomName}" in the apartment: ${rooms.map((r) => r.name).join(', ')}`,
    );
  const input = room ? { roomId: room.id } : {};
  const result = room ? await client.callTool({ name: show.name, arguments: input }) : whole;
  return {
    tool: show.name,
    tools: tools.map((tool) => tool.name),
    uri,
    appOnly,
    resource,
    rooms,
    room,
    input,
    result,
  };
}

const inScript = (code) => code.replaceAll(/<\/(script)/gi, '<\\/$1');

export function hostPage({ html, input, result, scene, host = hostSource() }) {
  const data = inScript(JSON.stringify({ html, input, result, scene }));
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>my-home viewer in a host page</title>
  </head>
  <body style="margin: 0; padding: 1rem; font-family: system-ui, sans-serif">
    <div id="view" style="max-width: 60rem; margin: 0 auto"></div>
    <script type="application/json" id="data">${data}</script>
    <script type="module">
${inScript(host)}
const { html, input, result, scene } = JSON.parse(document.getElementById('data').textContent);
window.myHomeHost = mountHost(document.getElementById('view'), {
  html,
  input,
  result,
  context: {
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    displayMode: 'inline',
    availableDisplayModes: ['inline'],
    platform: 'web',
    containerDimensions: { maxHeight: 720 },
  },
  callTool: async ({ name }) => {
    if (name !== 'get_viewer_scene') throw new Error('This page holds the scene only');
    return scene;
  },
});
    </script>
  </body>
</html>
`;
}
