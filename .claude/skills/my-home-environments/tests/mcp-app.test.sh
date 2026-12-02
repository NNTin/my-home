#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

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

cat >"$work/site-curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >>"$STUB_DIR/site-calls"
case "$2" in
  /api/access/keys)
    [[ ${STUB_KEYS:-on} == on ]] || exit 22
    made='{"key":"mhk_key1","grant":{"id":"grant-1"}}'
    printf '%s\n' "${STUB_MADE:-$made}"
    ;;
  /api/access/grants/*/revoke) echo '{}' ;;
  *) exit 22 ;;
esac
STUB
cat >"$work/program.mjs" <<'STUB'
import { appendFileSync, writeFileSync } from 'node:fs';
const [out, room] = process.argv.slice(2);
appendFileSync(`${process.env.STUB_DIR}/program`, `${process.env.MCP_KEY} ${process.env.SITE_BASE} [${room}]\n`);
if (process.env.STUB_PROGRAM === 'fails') process.exit(7);
writeFileSync(out, '<html></html>');
console.log(out);
STUB
chmod +x "$work/site-curl"
export SITE_CURL="$work/site-curl" STUB_DIR="$work" MCP_APP_HOST_PROGRAM="$work/program.mjs" TMPDIR="$work"

pass=0 fail=0
check() {
  local name=$1
  shift
  if "$@"; then
    pass=$((pass + 1))
    echo "ok    $name"
  else
    fail=$((fail + 1))
    echo "FAIL  $name"
  fi
}
run() {
  rm -f "$work/site-calls" "$work/program"
  code=0
  "$scripts/mcp-app-host.sh" "$@" >"$work/out" 2>"$work/err" || code=$?
}

run staging --room Kitchen --out "$work/view.html"
check 'mcp-app-host.sh writes the page and prints where' test "$(cat "$work/out")" = "$work/view.html"
check 'it made a key of one hour under its own name, for reading' grep -q -- '/api/access/keys -X POST .*"name":"mcp-app-host.sh","scopes":\["home:read"\],"expiresIn":"1h"' "$work/site-calls"
check 'gave it and the address to the program, with the room' grep -qx 'mhk_key1 https://home-staging.nntin.xyz \[Kitchen\]' "$work/program"
check 'and revoked it at the end' grep -q -- '/api/access/grants/grant-1/revoke -X POST' "$work/site-calls"
check 'the key is in no output' test "$(cat "$work/out" "$work/err" | grep -c mhk_ || true)" -eq 0

run staging
check 'without --out the page goes to the temp directory' grep -qE "^$work/my-home-staging-mcp-app-[0-9-]+\.html$" "$work/out"
check 'and without --room the whole apartment is shown' grep -q '\[\]$' "$work/program"

STUB_PROGRAM=fails run staging --out "$work/view.html"
check 'the script preserves the exit status of the program' test "$code" -eq 7
check 'and the key is revoked all the same' grep -q -- '/api/access/grants/grant-1/revoke -X POST' "$work/site-calls"

repo=$(cd "$scripts/../../../.." && pwd)
run staging --out "$repo/view.html"
check 'a page inside the repository is refused' test "$code" -eq 1
check 'before any key is made' test ! -e "$work/site-calls"
run staging --out "$work/view.txt"
check 'so is a file that is no .html' test "$code" -eq 1

STUB_KEYS=off run staging --out "$work/view.html"
check 'without a key there is nothing to show' test "$code" -eq 1
check 'and the program does not run' test ! -e "$work/program"
STUB_MADE='{"key":"something else"}' run staging --out "$work/view.html"
check 'an answer that is no key is refused' test "$code" -eq 1

run
check 'no environment is a usage error' test "$code" -eq 2
run staging --room
check 'so is an option without its value' test "$code" -eq 2

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
