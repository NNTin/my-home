#!/usr/bin/env bash
set -uo pipefail

usage_text() {
  cat <<'USAGE'
chart-release.sh <chart-version>   (the output of `helm push` on stdin)

The release an environment reports once Flux has rolled out the chart that `helm push` just pushed: the chart version, a
plus and the first 12 hex digits of the chart's digest (0.1.0-staging.595+51c71a2e5d00), which is what Flux appends to
the version and the chart gives the pods as APP_RELEASE. Another push of the same version has another digest, so the
release tells one deploy from the next. Prints the release; exit 1 when the output names no digest, 2 on a usage error.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -eq 1 ]] || {
  usage_text >&2
  exit 2
}

digest=$(grep -oE -m1 'Digest: sha256:[0-9a-f]{64}' | cut -d: -f3)
if [[ -z $digest ]]; then
  echo "::error::helm push printed no chart digest, the release cannot be known"
  exit 1
fi
printf '%s+%s\n' "$1" "${digest:0:12}"
