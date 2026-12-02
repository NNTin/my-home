#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
mcp-app-host.sh <staging|production> [--room <name or id>] [--out file.html]

Writes one HTML file that shows the MCP App's viewer of an environment (docs/mcp.md § The app) in a desktop
browser, without an AI client: open the file it prints. The page plays the host with the host page of this
checkout (apps/web/src/mcp-app/host/host.js): the viewer's HTML, read from the environment (resources/read),
in a sandboxed frame under the policy of a resource that declares nothing, with the input and the result of
show_home (the whole apartment, or --room) and the scene of get_viewer_scene.
Everything is read now and written into the file: the page holds no key and asks the environment nothing, so
it shows the home as it was when the script ran. It holds the apartment's geometry: it goes to the temp
directory unless --out says otherwise, readable by its owner only, and never into the repository.
Read-only: it calls read tools with an access key of one hour named "mcp-app-host.sh" and revokes the key
at the end.
Exit 0 written, 1 an error (the MCP App is off there, an unknown room), 2 usage.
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

[[ $# -ge 1 ]] || usage
resolve_env "$1"
shift
out='' room=''
while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --out) out=$2 ;;
    --room) room=$2 ;;
    *) usage ;;
  esac
  shift 2
done
out=${out:-${TMPDIR:-/tmp}/my-home-$SITE_ENV-mcp-app-$(date +%Y%m%d-%H%M%S).html}
[[ $out == /* ]] || out="$PWD/$out"
[[ $out == *.html ]] || die "--out must end in .html"
repo=$(cd "$script_dir/../../../.." && pwd)
[[ $out != "$repo"/* ]] || die "--out is inside the repository: the file holds the home's geometry, write it elsewhere"
require_tools jq node

site_curl=${SITE_CURL:-$script_dir/site-curl.sh}
grant=''
revoke() {
  [[ -n $grant ]] || return 0
  "$site_curl" "$SITE_ENV" "/api/access/grants/$grant/revoke" -X POST >/dev/null ||
    warn "could not revoke the key of this script on $SITE_HOST: it expires within the hour"
}
trap revoke EXIT

made=$("$site_curl" "$SITE_ENV" /api/access/keys -X POST -H 'content-type: application/json' \
  -d '{"name":"mcp-app-host.sh","scopes":["home:read"],"expiresIn":"1h"}') ||
  die "could not create an access key on $SITE_HOST (is MCP on there?)"
grant=$(jq -r '.grant.id // empty' <<<"$made")
key=$(jq -r '.key // empty' <<<"$made")
[[ $key == mhk_* && -n $grant ]] || die "creating an access key on $SITE_HOST returned an unexpected response"

status=0
MCP_KEY=$key SITE_BASE=$SITE_BASE node "${MCP_APP_HOST_PROGRAM:-$script_dir/mcp-app-host.mjs}" "$out" "$room" || status=$?
exit "$status"
