#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
mcp-app-smoke.sh <staging|production> [--out file.png]

Smoke test of the MCP App, the viewer of the apartment an AI client shows in its chat
(docs/mcp.md § The app), in headless Chromium, without an AI client. It creates an access key of one hour
named "mcp-app-smoke.sh" (home:read), reads the tool list and the viewer's HTML from the environment
(resources/read), and plays the host with the host page of this checkout
(apps/web/src/mcp-app/host/host.js): the HTML in a sandboxed frame on an origin of its own, under the policy
of a resource that declares nothing, with the input and the result of a real show_home for the kitchen, and
the view's tool calls passed on to the environment with the key. At a desktop's and at a phone's size with
touch it passes when the picture settles on the kitchen and its pixels vary, the buttons fit, a press on
another room focuses it and tells the model (with the camera, only where it stands once it looks there), the
view captures itself at the asked size, it asked the host for the scene only, teardown lets the picture go,
the frame made no request, and nothing logged an error (a blocked request is one).
Captures: capture_top_down answers a PNG of the stated size under its cap and within its time, its pixels
vary, the same call draws the same bytes, the labels are written in (a font is there), and a room's picture
covers that room's rectangle. Where the 3D pictures are offered (a render service runs), capture_current_view,
capture_multiple_angles, capture_selected_object and the plan's style "render" answer JPEGs of the stated
size that are not empty and differ, within their times, which it prints; with MCP_RENDER=required an
environment that does not offer them fails.
The picture view: every capture tool names it, resources/read answers it, a capture answers image content
then text, and in the host page the view shows that picture at its size with its label, loads no scene,
makes no request and says the tool's sentence for an error.
Read-only: it calls read tools only; the key is revoked at the end, also when a step fails.
Exit 0 when every check passes, 1 when one fails or on an error, 2 usage.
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
out=''
while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 && $1 == --out ]] || usage
  out=$2
  shift 2
done
out=${out:-${TMPDIR:-/tmp}/my-home-$SITE_ENV-mcp-app-$(date +%Y%m%d-%H%M%S).png}
[[ $out == /* ]] || out="$PWD/$out"
[[ $out == *.png ]] || die "--out must end in .png"
require_tools jq node

site_curl=${SITE_CURL:-$script_dir/site-curl.sh}
"$script_dir/screenshot.sh" --check >/dev/null
export MY_HOME_PLAYWRIGHT_DIR=${MY_HOME_PLAYWRIGHT_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright}

grant=''
trap '
  if [[ -n $grant ]]; then
    "$site_curl" "$SITE_ENV" "/api/access/grants/$grant/revoke" -X POST >/dev/null ||
      warn "could not revoke the key of this check on $SITE_HOST: it expires within the hour"
  fi
' EXIT

made=$("$site_curl" "$SITE_ENV" /api/access/keys -X POST -H 'content-type: application/json' \
  -d '{"name":"mcp-app-smoke.sh","scopes":["home:read"],"expiresIn":"1h"}') ||
  die "could not create an access key on $SITE_HOST (is MCP on there?)"
grant=$(jq -r '.grant.id // empty' <<<"$made")
key=$(jq -r '.key // empty' <<<"$made")
[[ $key == mhk_* && -n $grant ]] || die "creating an access key on $SITE_HOST returned an unexpected response"

node_cmd=(node)
command -v ao-heavy >/dev/null 2>&1 && [[ ${AO_HEAVY_ACTIVE:-} != 1 ]] && node_cmd=(ao-heavy node)
status=0
MCP_KEY=$key SITE_BASE=$SITE_BASE "${node_cmd[@]}" "$script_dir/mcp-app-smoke.mjs" "$out" || status=$?
exit "$status"
