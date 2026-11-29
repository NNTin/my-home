#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

PLAYWRIGHT_VERSION=1.65.1
MY_HOME_PLAYWRIGHT_DIR=${MY_HOME_PLAYWRIGHT_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright}
export MY_HOME_PLAYWRIGHT_DIR

usage_text() {
  cat <<'USAGE'
screenshot.sh <staging|production> [--path /?home=...] [--out file.png] [--viewport WxH] [--touch]
              [--canvas] [--click <playwright selector>]... [--drag DX,DY]... [--pad DX,DY,AMOUNT]... [--key KEY,AMOUNT]...
screenshot.sh --check

Screenshots the 3D viewer in headless Chromium (Playwright, kept outside the repository in
MY_HOME_PLAYWRIGHT_DIR, default ${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright; browsers in
~/.cache/ms-playwright). Waits for the loading screen to go and the 3D view to settle (off the viewer: for
every image in view and every catalogue thumbnail in view), then prints the final host, status, title and
console/page errors. Default --out: ${TMPDIR:-/tmp}/my-home-<env>-<time>.png.
--click and --drag run in the given order after that, each followed by the same wait: --click clicks a
Playwright selector (e.g. 'label:has-text("Souterrain")'), --drag drags DX,DY pixels from the canvas centre
(orbits the camera). For walk mode (--path '/?walk=first' or '/?walk=third'): --pad holds the movement pad
deflected by DX,DY pixels (up to 44; up is negative DY and walks forward, left turns left) and --key holds a
key (w, a, s, d, q, e, ArrowUp, ...), each until the figure has walked or turned AMOUNT (3m, 1.5m, 90deg),
then waits for it to stand still: the same pose on every machine.
--touch emulates a phone (touch screen, coarse pointer); the phone layout also shows without it at phone
sizes such as 390x844 or 844x390. Open a panel with --path '/?panel=furniture&sheet=full' (docs/mobile.md).
--canvas shoots only the 3D canvas: every other element is hidden and the shot is clipped to the canvas, so UI
text (photo count, room names, panels) is left out; after a --drag page time is paused and advanced by a fixed
amount, so the shot does not depend on the frame rate. visual-diff.sh uses it.
--click-if-present skips a selector that is not visible, for controls introduced after an older deploy.
The site token is attached only to requests for the environment's own host and is never printed.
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

heavy() {
  if command -v ao-heavy >/dev/null 2>&1 && [[ ${AO_HEAVY_ACTIVE:-} != 1 ]]; then
    ao-heavy "$@"
  else
    "$@"
  fi
}

ensure_playwright() {
  local pkg="$MY_HOME_PLAYWRIGHT_DIR/node_modules/playwright/package.json" installed
  installed=$(jq -r '.version // empty' "$pkg" 2>/dev/null || true)
  if [[ $installed != "$PLAYWRIGHT_VERSION" ]]; then
    warn "installing playwright $PLAYWRIGHT_VERSION into $MY_HOME_PLAYWRIGHT_DIR (found: ${installed:-none})"
    mkdir -p "$MY_HOME_PLAYWRIGHT_DIR"
    [[ -f $MY_HOME_PLAYWRIGHT_DIR/package.json ]] || printf '{ "private": true }\n' >"$MY_HOME_PLAYWRIGHT_DIR/package.json"
    (cd "$MY_HOME_PLAYWRIGHT_DIR" &&
      heavy npm install --save-exact --no-audit --no-fund "playwright@$PLAYWRIGHT_VERSION" >&2)
  fi
  if ! (cd "$MY_HOME_PLAYWRIGHT_DIR" &&
    node -e 'process.exit(require("fs").existsSync(require("playwright").chromium.executablePath()) ? 0 : 1)'); then
    warn "installing Chromium for playwright $PLAYWRIGHT_VERSION into ~/.cache/ms-playwright"
    (cd "$MY_HOME_PLAYWRIGHT_DIR" && heavy node_modules/.bin/playwright install chromium >&2)
  fi
}

require_tools node jq
if [[ ${1:-} == --check ]]; then
  ensure_playwright
  heavy node "$script_dir/screenshot.mjs" --check
  exit
fi

[[ $# -ge 1 ]] || usage
resolve_env "$1"
shift
target=/ out='' viewport=1440x900 actions='[]' touch='' canvas=''
while [[ $# -gt 0 ]]; do
  if [[ $1 == --touch ]]; then
    touch='touch'
    shift
    continue
  fi
  if [[ $1 == --canvas ]]; then
    canvas='canvas'
    shift
    continue
  fi
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --path) target=$2 ;;
    --out) out=$2 ;;
    --viewport) viewport=$2 ;;
    --click | --click-if-present)
      click_key=click
      [[ $1 != --click-if-present ]] || click_key=clickIfPresent
      actions=$(jq -c --arg key "$click_key" --arg s "$2" '. + [{($key): $s}]' <<<"$actions")
      ;;
    --drag)
      [[ $2 =~ ^-?[0-9]+,-?[0-9]+$ ]] || die "--drag must be DX,DY in pixels, e.g. -300,0"
      actions=$(jq -c --arg d "$2" '. + [{drag: ($d | split(",") | map(tonumber))}]' <<<"$actions")
      ;;
    --pad)
      [[ $2 =~ ^-?[0-9]+,-?[0-9]+,[0-9]+(\.[0-9]+)?(m|deg)$ ]] || die "--pad must be DX,DY,AMOUNT, e.g. 0,-44,3m or -44,0,90deg"
      actions=$(jq -c --arg d "$2" '. + [{pad: ($d | split(",") | [(.[0] | tonumber), (.[1] | tonumber), .[2]])}]' <<<"$actions")
      ;;
    --key)
      [[ $2 =~ ^[A-Za-z]+,[0-9]+(\.[0-9]+)?(m|deg)$ ]] || die "--key must be KEY,AMOUNT, e.g. w,2m or q,45deg"
      actions=$(jq -c --arg d "$2" '. + [{key: ($d | split(","))}]' <<<"$actions")
      ;;
    *) usage ;;
  esac
  shift 2
done
[[ $target == /* ]] || target="/$target"
[[ $viewport =~ ^([0-9]+)x([0-9]+)$ ]] || die "--viewport must be WxH, e.g. 1440x900"
width=${BASH_REMATCH[1]} height=${BASH_REMATCH[2]}
out=${out:-${TMPDIR:-/tmp}/my-home-$SITE_ENV-$(date +%Y%m%d-%H%M%S).png}
[[ $out == /* ]] || out="$PWD/$out"

ensure_playwright
node_cmd=(node)
command -v ao-heavy >/dev/null 2>&1 && [[ ${AO_HEAVY_ACTIVE:-} != 1 ]] && node_cmd=(ao-heavy node)
"$script_dir/with-site-token.sh" "$SITE_ENV" -- \
  "${node_cmd[@]}" "$script_dir/screenshot.mjs" "$out" "$target" "$width" "$height" "$actions" "$touch" "$canvas"
