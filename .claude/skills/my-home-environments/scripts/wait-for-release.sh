#!/usr/bin/env bash
set -uo pipefail

usage_text() {
  cat <<'USAGE'
wait-for-release.sh <host> <commit> <release>

Waits until https://<host>/api/health/live (public) states both <commit> and <release>: the full sha the deploy
published and the chart version it pushed (0.1.0-<channel>.<run>, with .<attempt> after it from the second attempt
of a run). The release is what tells a rollout of this deploy from the environment already running the commit: a
rerun, or a pull request closed and opened again, deploys a commit the environment runs, and the commit alone
passes at once while Flux has not rolled anything out yet.
Environment: WAIT_TRIES (90) and WAIT_SLEEP (10) seconds between tries, CURL (curl) to read the page.
Flux gives the release the digest of its chart as semver build metadata (0.1.0-staging.595+51c71a2e5d00); it is not
compared. Exit 0 when both are stated, 1 when not within the tries, 2 on a usage error.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -eq 3 ]] || {
  usage_text >&2
  exit 2
}
host=$1 commit=$2 release=$3
tries=${WAIT_TRIES:-90}
pause=${WAIT_SLEEP:-10}
fetch=${CURL:-curl}

for ((attempt = 1; attempt <= tries; attempt++)); do
  json=$("$fetch" -fsS --max-time 10 -A 'Mozilla/5.0 (my-home CI)' "https://$host/api/health/live") || json=
  runs=$(jq -r '.commit // empty' <<<"$json" 2>/dev/null) || runs=
  rolled=$(jq -r '.release // empty' <<<"$json" 2>/dev/null) || rolled=
  rolled=${rolled%%+*}
  if [[ $runs == "$commit" && $rolled == "$release" ]]; then
    echo "https://$host runs $commit as release $release"
    exit 0
  fi
  echo "attempt $attempt: https://$host runs ${runs:-unknown} as release ${rolled:-unknown}, waiting for $commit as release $release"
  ((attempt == tries)) || sleep "$pause"
done
echo "::error::https://$host did not roll out release $release of $commit within $((tries * pause)) seconds"
exit 1
