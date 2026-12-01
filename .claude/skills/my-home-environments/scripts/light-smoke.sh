#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
light-smoke.sh <staging|production>

Smoke test of the light while walking, in headless Chromium, on a phone-sized screen (390x844, touch) and a
desktop one (1440x900), in first person at the fast tier. It reads the home, finds an inner door and the
apartment's door to the outside, puts the figure in front of each (a walk session in the browser's own
storage) and pushes the pad gently through the door and back. At every stop it waits for the settled view,
shoots the scene's canvas alone and takes the mean brightness of its pixels (0 to 1). Checks: no stop is more
than 0.25 m from the one before; between two stops the brightness changes by at most 0.05; the sun, the
environment and the exposure the app reports (?perf=1) are the same at every stop, and no light is at the
eye. A build that does not report its light state is checked for the brightness only.
Exit 0 when every check passes. Read-only: it takes no photo and changes nothing. Uses the Playwright set-up
of screenshot.sh.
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

[[ $# -eq 1 ]] || usage
resolve_env "$1"

"$script_dir/screenshot.sh" --check >/dev/null
export MY_HOME_PLAYWRIGHT_DIR=${MY_HOME_PLAYWRIGHT_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright}
node_cmd=(node)
command -v ao-heavy >/dev/null 2>&1 && [[ ${AO_HEAVY_ACTIVE:-} != 1 ]] && node_cmd=(ao-heavy node)
"$script_dir/with-site-token.sh" "$SITE_ENV" -- "${node_cmd[@]}" "$script_dir/light-smoke.mjs"
