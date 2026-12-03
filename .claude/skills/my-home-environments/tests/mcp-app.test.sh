#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.env.SCRIPTS_DIR;
const { hostPage, hostSource, mcpClient, readApp, VIEWER_TYPE } = await import(
  pathToFileURL(path.join(dir, 'mcp-app.mjs')).href
);
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`ok    ${name}`);
};

const TOOLS = [
  { name: 'get_home' },
  { name: 'show_home', _meta: { ui: { resourceUri: 'ui://my-home/viewer/v1.html' } } },
  { name: 'get_viewer_scene', _meta: { ui: { visibility: ['app'] } } },
];
const ROOMS = [
  { id: 'souterrain-stair-hall', name: 'Stair hall' },
  { id: 'souterrain-kitchen', name: 'Kitchen' },
];
const fakeClient = (tools = TOOLS) => {
  const calls = [];
  const rpc = async (method, params) => {
    calls.push([method, params]);
    if (method === 'tools/list') return { tools };
    if (method === 'resources/read')
      return { contents: [{ mimeType: VIEWER_TYPE, text: '<html></html>', _meta: { ui: { csp: {} } } }] };
    throw new Error(`unexpected ${method}`);
  };
  const callTool = async (call) => {
    calls.push(['tools/call', call]);
    const room = ROOMS.find((r) => r.id === call.arguments.roomId);
    return { structuredContent: { rooms: ROOMS, focus: room ?? null } };
  };
  return { rpc, callTool, calls };
};

await check('the app is read through the tool that names a UI resource', async () => {
  const client = fakeClient();
  const app = await readApp(client, 'kitchen');
  assert.equal(app.tool, 'show_home');
  assert.equal(app.uri, 'ui://my-home/viewer/v1.html');
  assert.deepEqual(app.appOnly, ['get_viewer_scene']);
  assert.equal(app.resource.mimeType, VIEWER_TYPE);
  assert.deepEqual(app.input, { roomId: 'souterrain-kitchen' });
  assert.equal(app.result.structuredContent.focus.id, 'souterrain-kitchen');
  assert.deepEqual(client.calls[1], ['resources/read', { uri: 'ui://my-home/viewer/v1.html' }]);
});

await check('without a room it is the whole apartment, by one call of the tool', async () => {
  const client = fakeClient();
  const app = await readApp(client);
  assert.deepEqual(app.input, {});
  assert.equal(app.result.structuredContent.focus, null);
  assert.equal(client.calls.filter(([method]) => method === 'tools/call').length, 1);
});

await check('a room is found by its id too, and an unknown one is named with the rooms there are', async () => {
  assert.equal((await readApp(fakeClient(), 'souterrain-stair-hall')).room.name, 'Stair hall');
  await assert.rejects(readApp(fakeClient(), 'Attic'), /no room "Attic" in the apartment: Stair hall, Kitchen/);
});

await check('an environment without the app says so', async () => {
  await assert.rejects(readApp(fakeClient([{ name: 'get_home' }])), /is the MCP App on\?/);
});

await check('the client sends the key as the bearer token and gives the result, or the error', async () => {
  const sent = [];
  const answers = [
    { ok: true, json: async () => ({ result: { tools: [] } }) },
    { ok: true, json: async () => ({ error: { message: 'Unknown tool: nope' } }) },
    { ok: false, status: 401 },
  ];
  const client = mcpClient('https://site.test', 'mhk_key', async (url, init) => {
    sent.push([String(url), init]);
    return answers.shift();
  });
  assert.deepEqual(await client.rpc('tools/list'), { tools: [] });
  assert.equal(sent[0][0], 'https://site.test/api/mcp');
  assert.equal(sent[0][1].headers.authorization, 'Bearer mhk_key');
  assert.deepEqual(JSON.parse(sent[0][1].body), { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  await assert.rejects(client.callTool({ name: 'nope', arguments: {} }), /tools\/call: Unknown tool: nope/);
  await assert.rejects(client.rpc('tools/list'), /tools\/list: HTTP 401/);
});

await check('the host page holds the host, the view and the answers, and neither a key nor an address', () => {
  const page = hostPage({
    html: '<html><head></head><body><script>1</script></body></html>',
    input: { roomId: 'souterrain-kitchen' },
    result: { structuredContent: { focus: { id: 'souterrain-kitchen' } } },
    scene: { structuredContent: { contract: 1 } },
  });
  assert.ok(page.includes('export function mountHost('), 'the host page of the checkout');
  assert.ok(page.includes(hostSource().slice(0, 200)));
  const data = page.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1];
  assert.ok(!data.includes('</script>'), 'a script inside the view does not end the data');
  assert.deepEqual(JSON.parse(data).input, { roomId: 'souterrain-kitchen' });
  assert.equal(JSON.parse(data).html, '<html><head></head><body><script>1</script></body></html>');
  assert.ok(!/mhk_|https?:\/\/|Bearer/.test(page), 'no key, no address');
  assert.ok(page.includes("if (name !== 'get_viewer_scene')"), 'only the scene is answered');
});

console.log(`${passed} passed, 0 failed`);
JS

