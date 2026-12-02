#!/usr/bin/env bash
set -euo pipefail

usage_text() {
  cat <<'USAGE'
preview-hold.sh

Keeps the job that owns a pull request's preview alive while the checks of the same run use it, and returns as
soon as the last one has finished, so the cluster and its tunnel are destroyed right away. The checks are the
jobs of this run attempt whose name starts with "staging-checks (".
Environment: GITHUB_REPOSITORY, RUN_ID, RUN_ATTEMPT, GH_TOKEN (actions: read); PREVIEW_HOLD_SECONDS (1320: what
a 30-minute job has left after it built the cluster) and PREVIEW_HOLD_SLEEP (15).
Exit 0 when every check has finished, whatever its result; 1 when they did not finish in time: a check suite
that does not fit is made faster or split into shards, never given a longer limit.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

limit=${PREVIEW_HOLD_SECONDS:-1320}
pause=${PREVIEW_HOLD_SLEEP:-15}
started=$(date +%s)
while :; do
  state=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN_ID/attempts/$RUN_ATTEMPT/jobs?per_page=100" \
    --jq '[.jobs[] | select(.name | startswith("staging-checks (")) | .status] | "\(length) \(map(select(. != "completed")) | length)"') || state='0 0'
  read -r all open <<<"$state"
  if ((all > 0 && open == 0)); then
    echo "all $all checks have finished after $(($(date +%s) - started)) s: the preview can go"
    exit 0
  fi
  if (($(date +%s) - started >= limit)); then
    echo "::error::$open of $all checks were still running after $limit s: the preview is destroyed at its limit. Make the slowest check faster or split it into more shards (docs/deployment.md § Shards)."
    exit 1
  fi
  sleep "$pause"
done
