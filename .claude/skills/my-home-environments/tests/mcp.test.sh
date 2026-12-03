#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat >"$work/site-curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >>"$STUB_DIR/site-calls"
case "$2" in
  /api/access/keys)
    [[ ${STUB_KEYS:-on} == on ]] || exit 22
    made=$(cat "$STUB_DIR/keys-made" 2>/dev/null || echo 0)
    made=$((made + 1))
    echo "$made" >"$STUB_DIR/keys-made"
    printf '{"key":"mhk_key%s","grant":{"id":"grant-%s"}}\n' "$made" "$made"
    ;;
  /api/access/grants/*/revoke)
    [[ ${STUB_REVOKE:-on} == on ]] || exit 22
    id=${2#/api/access/grants/}
    echo "mhk_key${id#grant-}" | sed 's|/revoke||' >>"$STUB_DIR/revoked"
    echo '{}'
    ;;
  *) exit 22 ;;
esac
STUB

cat >"$work/curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
out='' headers='' method=GET key='' data=''
while (($#)); do
  case "$1" in
    -o) out=$2 && shift 2 ;;
    -D) headers=$2 && shift 2 ;;
    -X) method=$2 && shift 2 ;;
    -d) data=$2 && shift 2 ;;
    -w | --max-time) shift 2 ;;
    -H)
      if [[ $2 == @* ]]; then key=$(sed 's/^Authorization: Bearer //' "${2#@}"); fi
      shift 2
      ;;
    *) shift ;;
  esac
done
echo "$method ${key:-none}" >>"$STUB_DIR/mcp-calls"
if [[ ${STUB_NETWORK:-up} == down ]]; then
  printf '%s\n' '* Host home-staging.nntin.xyz:443 was resolved.' '* IPv4: 192.0.2.1, 192.0.2.2' '*   Trying 192.0.2.1:443...' \
    '> POST /api/mcp HTTP/2' '> authorization: Bearer mhk_key_shown_by_verbose' \
    'curl: (28) Connection timed out after 60002 milliseconds' >&2
  exit 28
fi
answer() {
  printf 'HTTP/2 %s\r\n%s\r\n\r\n' "$1" "$2" >"$headers"
  printf '%s' "$3" >"$out"
  printf '%s' "$1"
  exit 0
}
[[ ${STUB_EDGE:-open} == open ]] || answer 302 'location: https://auth.nntin.xyz/application/o/authorize/?x=1' ''
[[ $method != OPTIONS ]] || answer 204 'access-control-allow-origin: *' ''
if [[ -z $key || $key != mhk_key* ]] || grep -qx "$key" "$STUB_DIR/revoked" 2>/dev/null; then
  answer 401 'www-authenticate: Bearer resource_metadata="https://home-staging.nntin.xyz/.well-known/oauth-protected-resource"' '{}'
fi
[[ $method == POST ]] || answer 405 'allow: POST, OPTIONS' '{}'
id=$(jq '.id' <<<"$data")
[[ $(jq -r '.method' <<<"$data") != "${STUB_BROKEN:-none}" ]] || answer 500 'content-type: application/json' '{}'
case "$(jq -r '.method' <<<"$data")" in
  initialize) result='{"serverInfo":{"name":"my-home"}}' ;;
  tools/list) result=$(jq -c '{tools: .}' "${STUB_TOOLS:-$STUB_DIR/tools.json}") ;;
  resources/read) result="{\"contents\":[{\"mimeType\":\"text/html;profile=mcp-app\",\"text\":\"<html><head><title>${STUB_VIEWER:-my-home viewer}</title></head></html>\",\"_meta\":{\"ui\":{\"csp\":{}}}}]}" ;;
  tools/call)
    if [[ $(jq -r '.params.name' <<<"$data") == get_home ]]; then
      result='{"content":[{"type":"text","text":"{}"}],"structuredContent":{"id":"home","counts":{"rooms":10}}}'
    elif [[ $(jq -r '.params.name' <<<"$data") == show_home ]]; then
      result='{"content":[{"type":"text","text":"{}"}],"structuredContent":{"focus":null,"rooms":[{"id":"kitchen"}]}}'
    elif [[ $(jq -r '.params.name' <<<"$data") == get_viewer_scene ]]; then
      result='{"content":[{"type":"text","text":"{}"}],"structuredContent":{"contract":1,"home":{"rooms":[{"id":"kitchen"}]}}}'
    elif [[ $(jq -r '.params.name' <<<"$data") == get_room ]]; then
      result='{"content":[{"type":"text","text":"{\"code\":\"not-found\",\"message\":\"Room \\\"x\\\" not found\"}"}],"isError":true}'
    else
      answer 200 'content-type: application/json' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"error\":{\"code\":-32602,\"message\":\"Unknown tool: nope\"}}"
    fi
    ;;
  *) result='{}' ;;
esac
answer 200 'content-type: application/json' "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":$result}"
STUB
chmod +x "$work/site-curl" "$work/curl"

echo '[{"name":"whoami","title":"Who am I"},{"name":"get_home","title":"Home"}]' >"$work/tools.json"
echo '[{"name":"whoami","title":"Who am I","scope":null},{"name":"get_home","title":"Home","scope":"home:read"}]' >"$work/golden.json"
echo '[{"name":"whoami","title":"Who am I","scope":null}]' >"$work/other-golden.json"
export SITE_CURL="$work/site-curl" MCP_CURL="$work/curl" STUB_DIR="$work" SITE_AUTH_CACHE_DIR="$work/cache"
cache="$work/cache/home-staging.nntin.xyz.mcp-key.json"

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

fresh() {
  rm -rf "$work/cache" "$work/site-calls" "$work/mcp-calls" "$work/keys-made" "$work/revoked" "$work/names"
}

run() {
  code=0
  "$scripts/mcp.sh" "$@" >"$work/out" 2>"$work/err" || code=$?
}

holds() {
  jq -e "$1" "$2" >/dev/null
}

keys_made() {
  [[ $(cat "$work/keys-made" 2>/dev/null || echo 0) -eq $1 ]]
}

fresh
run staging tools
check 'tools prints the tools of tools/list' test "$(jq -r 'map(.name) | join(",")' "$work/out")" = 'whoami,get_home'
check 'it created one key, with the name, the scope and the hour' grep -q -- '/api/access/keys -X POST .*"name":"mcp.sh","scopes":\["home:read"\],"expiresIn":"1h"' "$work/site-calls"
check 'and sent it as the bearer token of /api/mcp' grep -qx 'POST mhk_key1' "$work/mcp-calls"
check 'the key is cached for its owner only' test "$(stat -c %a "$cache")" = 600
check 'beside its grant and its end' holds '.key == "mhk_key1" and .id == "grant-1" and .expires_at > now' "$cache"

run staging call get_home
check 'call prints the structured answer' holds '.id == "home" and .counts.rooms == 10' "$work/out"
check 'and reuses the cached key' keys_made 1

run staging call get_room '{"roomId":"x"}'
check 'a tool error exits 22' test "$code" -eq 22
check 'with its code and sentence on stderr' grep -q '"code":"not-found"' "$work/err"
check 'and nothing on stdout' test ! -s "$work/out"

run staging call nope
check 'an unknown tool is an error' test "$code" -eq 1
check 'that says so' grep -q 'Unknown tool: nope' "$work/err"

run staging call get_home 'not json'
check 'arguments that are no JSON object are refused' test "$code" -eq 1

run staging key
check 'key prints the cached key' test "$(cat "$work/out")" = mhk_key1

jq '.expires_at = (now | floor) + 60' "$cache" >"$work/soon" && mv "$work/soon" "$cache"
run staging key
check 'a key about to expire is replaced' test "$(cat "$work/out")" = mhk_key2

run staging revoke
check 'revoke revokes the grant of the cached key' grep -q -- '/api/access/grants/grant-2/revoke -X POST' "$work/site-calls"
check 'and forgets the key' test ! -e "$cache"
run staging revoke
check 'with no key there is nothing to revoke' test "$code" -eq 0

fresh
export CHECK_NAMES="$work/names"
run staging check --golden "$work/golden.json"
check 'the check passes against the golden of the commit' test "$code" -eq 0
check 'it checks every method without a token' test "$(grep -c ' none$' "$work/mcp-calls")" -eq 4
check 'the preflight' grep -q '^ok    OPTIONS /api/mcp answers the preflight' "$work/out"
check 'GET and DELETE with a key' test "$(grep -c 'with a key is 405 with Allow' "$work/out")" -eq 2
check 'the contract' grep -q '^ok    tools/list is the contract of this commit (2 tools)' "$work/out"
check 'the home' grep -q '^ok    get_home answers the home' "$work/out"
check 'and that the revoked key is refused' grep -q '^ok    the revoked key is refused' "$work/out"
check 'nothing fails or is skipped' test "$(grep -cE '^(FAIL|skip)' "$work/out")" -eq 0
check 'the key it made is revoked' test "$(cat "$work/revoked")" = mhk_key1
check 'and forgotten' test ! -e "$cache"
check 'and nothing is deleted: no DELETE goes to the api' test "$(grep -c -- '-X DELETE' "$work/site-calls")" -eq 0
check 'every check is named for the summary' test "$(wc -l <"$work/names")" -eq "$(grep -c '^ok ' "$work/out")"

fresh
run staging check --golden "$work/other-golden.json"
check 'a tools/list that differs from the golden fails the check' test "$code" -eq 1
check 'and says which check' grep -q '^FAIL  tools/list is the contract' "$work/out"
check 'the key is revoked all the same' test "$(cat "$work/revoked")" = mhk_key1

fresh
STUB_BROKEN=tools/list run staging check --golden "$work/golden.json"
check 'a step whose call fails fails the check' test "$code" -eq 1
check 'with a FAIL line for that step' grep -q '^FAIL  tools/list is the contract' "$work/out"
check 'the steps after it still run' grep -q '^ok    get_home answers the home' "$work/out"
check 'and the key is revoked all the same' test "$(cat "$work/revoked")" = mhk_key1

fresh
STUB_BROKEN=initialize STUB_REVOKE=off run staging check --golden "$work/golden.json"
check 'a revoke the api refuses fails the check' grep -q '^FAIL  the key is revoked' "$work/out"
check 'and the key stays cached, to be revoked later' test -e "$cache"
run staging revoke
check 'revoke then revokes it' test "$(cat "$work/revoked")" = mhk_key1
check 'and only then forgets it' test ! -e "$cache"

fresh
run staging key
STUB_REVOKE=off run staging revoke
check 'revoke fails when the api does not confirm' test "$code" -ne 0
check 'and keeps the key for another try' test -e "$cache"

mkdir "$work/app"
cp "$work/golden.json" "$work/app/golden.json"
echo '[{"name":"show_home","title":"Show the home","scope":"home:read","_meta":{"ui":{"resourceUri":"ui://my-home/viewer/v1.html"}}}]' >"$work/app/mcp-app-tools.json"
jq -s 'add | map(del(.scope))' "$work/app/golden.json" "$work/app/mcp-app-tools.json" >"$work/app/tools.json"

fresh
STUB_TOOLS="$work/app/tools.json" MCP_APP=required run staging check --golden "$work/app/golden.json"
check 'with the MCP App listed, the check passes against both goldens' test "$code" -eq 0
check 'and says the contract has the app' grep -q '^ok    tools/list is the contract of this commit with the MCP App (3 tools)' "$work/out"
check 'it reads the viewer' grep -q '^ok    resources/read answers the viewer, with a policy that declares nothing' "$work/out"
check 'calls show_home' grep -q '^ok    show_home answers the apartment and its rooms' "$work/out"
check 'and the scene' grep -q '^ok    get_viewer_scene answers the scene of contract 1' "$work/out"
check 'nothing fails or is skipped with the app' test "$(grep -cE '^(FAIL|skip)' "$work/out")" -eq 0

fresh
STUB_TOOLS="$work/app/tools.json" STUB_VIEWER='another page' run staging check --golden "$work/app/golden.json"
check 'a resource that is not the viewer fails the check' grep -q '^FAIL  resources/read answers the viewer' "$work/out"

fresh
run staging check --golden "$work/app/golden.json"
check 'without the app listed, the check passes where the app is not required' test "$code" -eq 0
check 'and does not ask for the viewer' test "$(grep -c 'resources/read' "$work/out")" -eq 0

fresh
MCP_APP=required run staging check --golden "$work/app/golden.json"
check 'where the app is required, a tool list without it fails' test "$code" -eq 1
check 'and says what to look at' grep -q '^FAIL  tools/list has the MCP App (it is the contract without show_home' "$work/out"
check 'the key is revoked after that too' test "$(cat "$work/revoked")" = mhk_key1

echo '[{"name":"capture_top_down","title":"Plan from above","scope":"home:read"},{"name":"capture_current_view","title":"Picture of the 3D view","scope":"home:read"}]' >"$work/app/mcp-render-tools.json"
jq -s '.[1] + [{"name":"capture_top_down","title":"The drawn plan","scope":"home:read"}]' "$work/app/golden.json" "$work/app/mcp-app-tools.json" >"$work/app/mcp-app-tools.next.json"
mv "$work/app/mcp-app-tools.next.json" "$work/app/mcp-app-tools.json"
jq -s 'add | map(del(.scope))' "$work/app/golden.json" "$work/app/mcp-app-tools.json" >"$work/app/tools.json"
jq -s '.[0] + (.[1] | map(select(.name != "capture_top_down"))) + .[2] | map(del(.scope))' "$work/app/golden.json" "$work/app/mcp-app-tools.json" "$work/app/mcp-render-tools.json" >"$work/app/render-tools.json"

fresh
STUB_TOOLS="$work/app/render-tools.json" MCP_APP=required MCP_RENDER=required run staging check --golden "$work/app/golden.json"
check 'with the 3D pictures listed, the check passes against the three goldens' test "$code" -eq 0
check 'and says the contract has them' grep -q '^ok    tools/list is the contract of this commit with the MCP App and its 3D pictures (5 tools)' "$work/out"

fresh
STUB_TOOLS="$work/app/tools.json" MCP_APP=required run staging check --golden "$work/app/golden.json"
check 'without the 3D pictures, the check passes where they are not required' test "$code" -eq 0
check 'and says the contract has the app' grep -q '^ok    tools/list is the contract of this commit with the MCP App (4 tools)' "$work/out"

fresh
STUB_TOOLS="$work/app/tools.json" MCP_APP=required MCP_RENDER=required run staging check --golden "$work/app/golden.json"
check 'where the 3D pictures are required, a tool list without them fails' test "$code" -eq 1
check 'and says what to look at' grep -q '^FAIL  tools/list has the 3D pictures (it is the contract without them' "$work/out"

fresh
STUB_EDGE=login run staging check --golden "$work/golden.json"
check 'while the edge asks for a login, the check is skipped, not failed' test "$code" -eq 0
check 'and says why' grep -q '^skip  the edge still asks for a login on /api/mcp' "$work/out"
check 'with a warning for the run' grep -q '^::warning::mcp on staging was skipped' "$work/out"
check 'no key is made for it' keys_made 0
MCP_EDGE=required STUB_EDGE=login run staging check --golden "$work/golden.json"
check 'once the exception is required, a login fails the check' test "$code" -eq 1
STUB_EDGE=login run staging tools
check 'a call exits 7 when the edge asks for a login' test "$code" -eq 7
check 'and names the exception' grep -q 'its exception is not in place' "$work/err"

fresh
STUB_KEYS=off run production tools
check 'where no key can be made, it says that MCP may be off' grep -q 'is MCP on there' "$work/err"

STUB_NETWORK=down run staging check --golden "$work/golden.json"
check 'a request the network never answered fails the check' test "$code" -ne 0
check 'and says which addresses it tried' grep -q 'Trying 192.0.2.1:443' "$work/err"
check 'and what curl said' grep -q 'curl: (28) Connection timed out' "$work/err"
check 'and that the Cloudflare location of this machine is not known, run by hand' grep -q "this machine's Cloudflare location: not known" "$work/err"
STUB_NETWORK=down SITE_EDGE_LOCATION=DFW run staging check --golden "$work/golden.json"
check 'and says what to do when the cause is outside the repository' grep -q "name it, wait or run the job again, and build no workaround" "$work/err"
check 'and names that location when the checks found it' grep -q "this machine's Cloudflare location: DFW" "$work/err"
check 'and nothing else of the verbose log, which holds the key' bash -c "! grep -q 'mhk_key_shown_by_verbose\|authorization' '$work/err' '$work/out'"

run staging
check 'no command is a usage error' test "$code" -eq 2
run staging dance
check 'so is an unknown one' test "$code" -eq 2
run nowhere tools
check 'and an unknown environment an error' test "$code" -eq 1

echo "$pass passed, $fail failed"
((fail == 0))
