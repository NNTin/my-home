#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
mobile-smoke.sh <staging|production> [--out file.png] [--home ID] [--shard I/N]

Smoke test of the phone layout (390x844 and 844x390, touch) in headless Chromium: the top bar and the
collapsed sheet leave the 3D view free, a tap opens and closes each panel, the level switcher cuts the
building away, a furniture item is placed and then dragged, rotated, long-pressed, duplicated and deleted by
touch, walk mode is entered and left, and held across the sheet is at the side. Ends with a screenshot (and
<out>-landscape.png). Also: nothing is drawn while nothing moves (WebGL draw calls are counted), the canvas'
pixel ratio is capped, every control has a name, and the web app manifest and its icons are served; finish
textures are asked for in one size per device and compile no shader when they arrive. Signed out (the
site token left off, on a phone and a desktop): the page says so and offers to sign in again, asks nothing
but whether the sign-in is back, links no manifest, and logs no blocked redirect to the sign-on.
Exit 0 when every check passes.
Read-only: every placement write is answered inside the browser (as the api would), every other write
(photos, photo requests, settings, the home) is refused there. Uses the Playwright set-up of
screenshot.sh. --home picks a home by id (default: the first one).
--shard I/N runs one of CI's shards of its parts (parts.mjs, shard-weights.json); all of them without.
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
out='' home='' shard=''
while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --out) out=$2 ;;
    --home) home=$2 ;;
    --shard) shard=$2 ;;
    *) usage ;;
  esac
  shift 2
done
out=${out:-${TMPDIR:-/tmp}/my-home-$SITE_ENV-mobile-$(date +%Y%m%d-%H%M%S).png}
[[ $out == /* ]] || out="$PWD/$out"
[[ $out == *.png ]] || die "--out must end in .png"
[[ -z $shard || $shard =~ ^[0-9]+/[0-9]+$ ]] || die "--shard must be I/N, e.g. 2/4"

"$script_dir/screenshot.sh" --check >/dev/null
export MY_HOME_PLAYWRIGHT_DIR=${MY_HOME_PLAYWRIGHT_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright}
node_cmd=(node)
command -v ao-heavy >/dev/null 2>&1 && [[ ${AO_HEAVY_ACTIVE:-} != 1 ]] && node_cmd=(ao-heavy node)
SITE_TOKEN_MIN_TTL=${SITE_TOKEN_MIN_TTL:-2700} \
  SMOKE_SHARD=$shard "$script_dir/with-site-token.sh" "$SITE_ENV" -- "${node_cmd[@]}" "$script_dir/mobile-smoke.mjs" "$out" ${home:+"$home"}
