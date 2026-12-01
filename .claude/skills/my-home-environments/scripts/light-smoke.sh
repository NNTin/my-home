#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
light-smoke.sh <staging|production> [--shard I/N]

Smoke test of the light while walking, in headless Chromium, in first person at the fast tier. It reads the
home, finds an inner door and the apartment's door to the outside, and starts the figure by a walk session in
the browser's own storage. On a phone-sized screen (390x844, touch) the figure starts 0.35 m in front of each
door, and the pad is pushed gently until it is 0.3 m past it and back until it is through the door again;
within 0.1 m of the door a stride is 4 cm, elsewhere 12 cm, so a walk has at most 21 stops. On a desktop screen (1280x720) it takes
one stride through the door, from 0.06 m in front of it: a desktop stop takes 20 to 90 s without a graphics
card, a phone stop 3 to 18 s. At every stop it waits for the settled view, shoots the
scene's canvas alone and takes the mean brightness of its pixels (0 to 1). Checks: no stop is more than
0.25 m from the one before; between two stops the brightness changes by at most 0.02 plus 1 for each metre
between them (the picture changes as the figure walks toward a door, by how far it walked; a light that
switches does not shrink with the step); the sun, the environment and the exposure the app reports (?perf=1)
are the same at every stop, and no light is at the eye. Every stop is printed. A build that does not report
its light state is checked for the brightness only. --shard I/N runs one shard of its four parts (a device
and a door each; parts.mjs).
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

[[ $# -ge 1 ]] || usage
resolve_env "$1"
shift
shard=''
while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 && $1 == --shard ]] || usage
  shard=$2
  shift 2
done
[[ -z $shard || $shard =~ ^[0-9]+/[0-9]+$ ]] || die "--shard must be I/N, e.g. 2/3"

"$script_dir/screenshot.sh" --check >/dev/null
export MY_HOME_PLAYWRIGHT_DIR=${MY_HOME_PLAYWRIGHT_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright}
node_cmd=(node)
command -v ao-heavy >/dev/null 2>&1 && [[ ${AO_HEAVY_ACTIVE:-} != 1 ]] && node_cmd=(ao-heavy node)
SMOKE_SHARD=$shard "$script_dir/with-site-token.sh" "$SITE_ENV" -- "${node_cmd[@]}" "$script_dir/light-smoke.mjs"
