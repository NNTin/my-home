#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
mcp.sh <staging|production> tools
mcp.sh <staging|production> call <tool> [json arguments]
mcp.sh <staging|production> key
mcp.sh <staging|production> revoke
mcp.sh <staging|production> check [--golden FILE]

Talks to a my-home environment's MCP endpoint (POST /api/mcp, docs/mcp.md) as an agent.
It signs in at the edge like site-curl.sh, creates an access key of one hour named "mcp.sh" with the scope
home:read (POST /api/access/keys), caches it beside the site token (0600) and sends it as the bearer token of
/api/mcp, which is a public path of the edge. The keys show in the app's AI access tab and expire by themselves.
  tools    prints the tools the key may call (tools/list), as JSON
  call     calls one tool and prints its answer (structuredContent) as JSON; a tool error (an unknown id,
           an invalid argument) goes to stderr with exit 22
  key      prints the key, creating one if the cached one is gone or about to expire
  revoke   revokes the cached key and, once the api has confirmed, forgets it
  check    the staging check: the edge lets /api/mcp through for every method (401 or 405, never the
           login's 302), the preflight answers, initialize, tools/list equals the contract golden
           (apps/api/test/__golden__/mcp-tools.json of this checkout, or FILE), get_home answers, and the
           key is revoked and then refused. Where the MCP App is on, tools/list equals that golden and
           mcp-app-tools.json beside it, and resources/read, show_home and get_viewer_scene answer; with
           MCP_APP=required a tool list without the app fails, and with MCP_RENDER=required one without the 3D
           pictures of the render service (the golden mcp-render-tools.json beside it). The key is revoked also when a step fails or the check
           ends early; its revoked row stays in the AI access list until the api purges it. Prints one line per check (ok, FAIL, skip). While the edge
           still asks for a login on /api/mcp it prints skip and exits 0; with MCP_EDGE=required that fails.
Exit 0 done, 1 a check failed or an error, 2 usage, 7 the edge asks for a login on /api/mcp, 22 a tool error.
USAGE
}

usage() {
  usage_text >&2
  exit 2
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

[[ $# -ge 2 ]] || usage
resolve_env "$1"
command=$2
shift 2
require_tools curl jq

site_curl=${SITE_CURL:-$script_dir/site-curl.sh}
mcp_curl=${MCP_CURL:-curl}
key_cache="$SITE_AUTH_CACHE_DIR/$SITE_HOST.mcp-key.json"
MCP_BODY=$(mktemp)
MCP_HEADERS=$(mktemp)
MCP_TRACE=$(mktemp)
revoke_on_exit=0
cleanup() {
  if [[ $revoke_on_exit == 1 ]]; then
    revoke_key || warn "could not revoke the key of this check on $SITE_HOST: it expires within the hour"
  fi
  rm -f "$MCP_BODY" "$MCP_HEADERS" "$MCP_TRACE"
}
trap cleanup EXIT
MCP_STATUS=''
MCP_KEY=''
rpc_id=0

create_key() {
  local made tmp
  made=$("$site_curl" "$SITE_ENV" /api/access/keys -X POST -H 'content-type: application/json' \
    -d '{"name":"mcp.sh","scopes":["home:read"],"expiresIn":"1h"}') ||
    die "could not create an access key on $SITE_HOST (is MCP on there? production's is off until the owner says)"
  ensure_cache_dir
  tmp=$(mktemp "$SITE_AUTH_CACHE_DIR/.mcp-key.XXXXXX")
  if ! jq -e --argjson now "$(date +%s)" \
    'select(.key | type == "string" and startswith("mhk_")) | {key, id: .grant.id, expires_at: ($now + 3600)}' \
    <<<"$made" >"$tmp" 2>/dev/null; then
    rm -f "$tmp"
    die "creating an access key on $SITE_HOST returned an unexpected response"
  fi
  chmod 600 "$tmp"
  mv -f "$tmp" "$key_cache"
}

mcp_key() {
  local expires
  if [[ ${1:-} != --force && -f $key_cache ]]; then
    expires=$(jq -r '.expires_at // 0' "$key_cache" 2>/dev/null) || expires=0
    if ((expires - SITE_TOKEN_REFRESH_SECONDS > $(date +%s))); then
      MCP_KEY=$(jq -r '.key // empty' "$key_cache")
      [[ -z $MCP_KEY ]] || return 0
    fi
  fi
  create_key
  MCP_KEY=$(jq -r .key "$key_cache")
}

mcp_request() {
  local method=$1 key=$2 body=${3:-}
  local args=(-sS -v --max-time "${SITE_CURL_MAX_TIME:-60}" -o "$MCP_BODY" -D "$MCP_HEADERS" -w '%{http_code}' -X "$method")
  [[ -z $body ]] || args+=(-H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d "$body")
  : >"$MCP_HEADERS"
  if [[ -n $key ]]; then
    MCP_STATUS=$("$mcp_curl" "${args[@]}" -H @<(auth_header "$key") "$SITE_BASE/api/mcp" 2>"$MCP_TRACE") || unanswered
  else
    MCP_STATUS=$("$mcp_curl" "${args[@]}" "$SITE_BASE/api/mcp" 2>"$MCP_TRACE") || unanswered
  fi
}

unanswered() {
  grep -E '^(curl: |\* +(Trying |Connected to |connect to |Failed to connect|Host .* was resolved|IPv[46]: |Immediate connect fail|ipv[46] connect timeout))' "$MCP_TRACE" >&2 || true
  echo "this machine's Cloudflare location: ${SITE_EDGE_LOCATION:-not known}" >&2
  echo "when the cause is GitHub's or Cloudflare's (their status pages, the runner's region, this location): name it, wait or run the job again, and build no workaround" >&2
  return 1
}

header() {
  awk -v name="$1:" 'tolower($1) == name { sub(/\r$/, ""); $1 = ""; sub(/^ /, ""); print }' "$MCP_HEADERS" | tail -n1
}

asks_for_login() {
  [[ $MCP_STATUS == 30[1237] && $(header location) == "https://$AUTH_HOST"* ]]
}

no_login() {
  asks_for_login || return 0
  warn "the edge asks for a login on /api/mcp of $SITE_HOST: its exception is not in place (docs/mcp.md § Access)"
  exit 7
}

rpc() {
  local method=$1 params=${2:-\{\}} body
  rpc_id=$((rpc_id + 1))
  body=$(jq -cn --arg method "$method" --argjson params "$params" --argjson id "$rpc_id" \
    '{jsonrpc: "2.0", id: $id, method: $method, params: $params}') || die "the arguments are not JSON: $params"
  mcp_key
  mcp_request POST "$MCP_KEY" "$body" || die "request to $SITE_HOST failed (network error)"
  no_login
  if [[ $MCP_STATUS == 401 ]]; then
    mcp_key --force
    mcp_request POST "$MCP_KEY" "$body" || die "request to $SITE_HOST failed (network error)"
  fi
  [[ $MCP_STATUS == 200 ]] || die "POST /api/mcp on $SITE_HOST: HTTP $MCP_STATUS $(head -c 300 "$MCP_BODY")"
  if jq -e 'has("error")' "$MCP_BODY" >/dev/null 2>&1; then
    die "$method: $(jq -r '.error.message' "$MCP_BODY")"
  fi
  jq -e '.result' "$MCP_BODY" 2>/dev/null || die "$method: the answer has no result"
}

revoke_key() {
  local id
  [[ -f $key_cache ]] || return 0
  id=$(jq -r '.id // empty' "$key_cache" 2>/dev/null) || id=
  if [[ -n $id ]]; then
    "$site_curl" "$SITE_ENV" "/api/access/grants/$id/revoke" -X POST >/dev/null || return 1
  fi
  rm -f "$key_cache"
}

failures=0
said() {
  printf '%-5s %s\n' "$1" "$2"
  [[ -z ${CHECK_NAMES:-} || $1 == skip ]] || printf '%s\t%s\n' "$1" "$2" >>"$CHECK_NAMES"
  [[ $1 != FAIL ]] || failures=$((failures + 1))
}

status_is() {
  [[ $MCP_STATUS == "$1" ]]
}

unauthorized() {
  status_is 401 && [[ $(header www-authenticate) == *"resource_metadata=\"$SITE_BASE/.well-known/oauth-protected-resource\""* ]]
}

not_allowed() {
  status_is 405 && [[ $(header allow) == 'POST, OPTIONS' ]]
}

check() {
  local golden=$1 method listed
  mcp_request POST '' '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' || die "request to $SITE_HOST failed (network error)"
  if asks_for_login; then
    if [[ ${MCP_EDGE:-} == required ]]; then
      said FAIL "the edge lets POST /api/mcp through (it asks for a login: HTTP $MCP_STATUS)"
      return 0
    fi
    said skip "the edge still asks for a login on /api/mcp of $SITE_HOST: its exception is not in place (docs/mcp.md § Access)"
    echo "::warning::mcp on staging was skipped: the edge still asks for a login on /api/mcp (docs/mcp.md § Access)"
    return 0
  fi
  if unauthorized; then said ok 'POST /api/mcp without a token is 401 with the resource metadata'; else said FAIL "POST /api/mcp without a token is 401 with the resource metadata (HTTP $MCP_STATUS)"; fi
  for method in GET DELETE; do
    mcp_request "$method" '' || die "request to $SITE_HOST failed (network error)"
    if unauthorized; then said ok "$method /api/mcp without a token is 401, never the login"; else said FAIL "$method /api/mcp without a token is 401, never the login (HTTP $MCP_STATUS)"; fi
  done
  mcp_request OPTIONS '' || die "request to $SITE_HOST failed (network error)"
  if status_is 204; then said ok 'OPTIONS /api/mcp answers the preflight'; else said FAIL "OPTIONS /api/mcp answers the preflight (HTTP $MCP_STATUS)"; fi

  revoke_on_exit=1
  mcp_key --force
  for method in GET DELETE; do
    mcp_request "$method" "$MCP_KEY" || die "request to $SITE_HOST failed (network error)"
    if not_allowed; then said ok "$method /api/mcp with a key is 405 with Allow"; else said FAIL "$method /api/mcp with a key is 405 with Allow (HTTP $MCP_STATUS)"; fi
  done

  if rpc initialize '{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"mcp.sh","version":"1"}}' |
    jq -e '.serverInfo.name == "my-home"' >/dev/null; then
    said ok 'initialize answers as my-home'
  else
    said FAIL 'initialize answers as my-home'
  fi
  local app_golden render_golden with_app='' with_render='' has_app=0
  app_golden="$(dirname "$golden")/mcp-app-tools.json"
  render_golden="$(dirname "$golden")/mcp-render-tools.json"
  [[ ! -f $app_golden ]] || with_app=$(jq -S -s 'add | map(del(.scope))' "$golden" "$app_golden")
  [[ ! -f $app_golden || ! -f $render_golden ]] ||
    with_render=$(jq -S -s '.[0] + (.[1] | map(select(.name != "capture_top_down"))) + .[2] | map(del(.scope))' \
      "$golden" "$app_golden" "$render_golden")
  listed=$(rpc tools/list | jq -S '.tools') || listed=''
  if [[ -n $with_render && $listed == "$with_render" ]]; then
    has_app=1
    said ok "tools/list is the contract of this commit with the MCP App and its 3D pictures ($(jq length <<<"$listed") tools)"
  elif [[ -n $with_app && $listed == "$with_app" ]]; then
    has_app=1
    if [[ ${MCP_RENDER:-} == required ]]; then
      said FAIL 'tools/list has the 3D pictures (it is the contract without them: is RENDER_URL set, and the render service running?)'
    else
      said ok "tools/list is the contract of this commit with the MCP App ($(jq length <<<"$listed") tools)"
    fi
  elif [[ -n $listed && $listed == "$(jq -S 'map(del(.scope))' "$golden")" ]]; then
    if [[ ${MCP_APP:-} == required ]]; then
      said FAIL 'tools/list has the MCP App (it is the contract without show_home: is MCP_APP_ENABLED set, and the viewer in the api image?)'
    else
      said ok "tools/list is the contract of this commit ($(jq length <<<"$listed") tools)"
    fi
  else
    said FAIL 'tools/list is the contract of this commit (it failed, or differs from the golden)'
  fi
  if ((has_app)); then
    if rpc resources/read '{"uri":"ui://my-home/viewer/v1.html"}' |
      jq -e '.contents[0] | .mimeType == "text/html;profile=mcp-app" and (.text | test("<title>my-home viewer</title>")) and ._meta.ui.csp == {}' >/dev/null; then
      said ok 'resources/read answers the viewer, with a policy that declares nothing'
    else
      said FAIL 'resources/read answers the viewer, with a policy that declares nothing'
    fi
    if rpc tools/call '{"name":"show_home","arguments":{}}' |
      jq -e '.isError != true and (.structuredContent.rooms | length > 0) and .structuredContent.focus == null' >/dev/null; then
      said ok 'show_home answers the apartment and its rooms'
    else
      said FAIL 'show_home answers the apartment and its rooms'
    fi
    if rpc tools/call '{"name":"get_viewer_scene","arguments":{}}' |
      jq -e '.isError != true and .structuredContent.contract == 1 and (.structuredContent.home.rooms | length > 0)' >/dev/null; then
      said ok 'get_viewer_scene answers the scene of contract 1'
    else
      said FAIL 'get_viewer_scene answers the scene of contract 1'
    fi
  fi
  if rpc tools/call '{"name":"get_home","arguments":{}}' |
    jq -e '.isError != true and (.structuredContent.id | type == "string") and .structuredContent.counts.rooms > 0' >/dev/null; then
    said ok 'get_home answers the home'
  else
    said FAIL 'get_home answers the home'
  fi

  MCP_KEY=$(jq -r '.key // empty' "$key_cache" 2>/dev/null) || MCP_KEY=
  if revoke_key; then
    revoke_on_exit=0
    said ok 'the key is revoked'
  else
    said FAIL 'the key is revoked'
  fi
  mcp_request POST "$MCP_KEY" '{"jsonrpc":"2.0","id":9,"method":"tools/list"}' || die "request to $SITE_HOST failed (network error)"
  if status_is 401; then said ok 'the revoked key is refused'; else said FAIL "the revoked key is refused (HTTP $MCP_STATUS)"; fi
}

case "$command" in
  tools)
    [[ $# -eq 0 ]] || usage
    rpc tools/list | jq '.tools'
    ;;
  call)
    [[ $# -ge 1 && $# -le 2 ]] || usage
    arguments=${2:-\{\}}
    jq -e 'type == "object"' <<<"$arguments" >/dev/null 2>&1 || die "the arguments must be a JSON object: $arguments"
    result=$(rpc tools/call "$(jq -cn --arg name "$1" --argjson arguments "$arguments" '{name: $name, arguments: $arguments}')")
    if jq -e '.isError == true' <<<"$result" >/dev/null; then
      jq -r '.content[0].text' <<<"$result" >&2
      exit 22
    fi
    jq '.structuredContent' <<<"$result"
    ;;
  key)
    [[ $# -eq 0 ]] || usage
    mcp_key
    printf '%s\n' "$MCP_KEY"
    ;;
  revoke)
    [[ $# -eq 0 ]] || usage
    revoke_key
    ;;
  check)
    golden="$script_dir/../../../../apps/api/test/__golden__/mcp-tools.json"
    if [[ ${1-} == --golden ]]; then
      [[ $# -eq 2 ]] || usage
      golden=$2
    elif [[ $# -ne 0 ]]; then
      usage
    fi
    [[ -f $golden ]] || die "no contract golden at $golden"
    check "$golden"
    ((failures == 0)) || exit 1
    ;;
  *) usage ;;
esac
