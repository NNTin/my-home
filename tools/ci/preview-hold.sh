#!/usr/bin/env bash
set -euo pipefail

usage_text() {
  cat <<'USAGE'
preview-hold.sh

Keeps the job that owns a pull request's preview alive while the checks of the same run attempt use it, and
returns as soon as the last one has finished, so the cluster and its tunnel are destroyed right away. The checks
are the jobs whose name starts with "staging-checks (", and only those that ran in this attempt: after "Re-run
failed jobs" GitHub lists the jobs it did not run again too, as finished, with the times of the attempt before,
so a job counts when it started after this attempt did or has not finished. The hold also waits for the job
"preview-ready" of this attempt: the checks exist only once it has finished.
Environment: GITHUB_REPOSITORY, RUN_ID, RUN_ATTEMPT, GH_TOKEN (actions: read); PREVIEW_HOLD_SECONDS (1320: what
a 30-minute job has left after it built the cluster) and PREVIEW_HOLD_SLEEP (15).
Exit 0 when every check of this attempt passed (or none ran: this attempt only built the preview again).
Exit 3 when one failed, was cancelled or was skipped: the job then fails too, so that "Re-run failed jobs"
runs it again with the checks and they find a preview. Exit 1 when the checks did not finish in time: a check
suite that does not fit is made faster or split into shards, never given a longer limit.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

limit=${PREVIEW_HOLD_SECONDS:-1320}
pause=${PREVIEW_HOLD_SLEEP:-15}
started=$(date +%s)
run="repos/$GITHUB_REPOSITORY/actions/runs/$RUN_ID/attempts/$RUN_ATTEMPT"
since=''
while :; do
  [[ -n $since ]] || since=$(gh api "$run" --jq .run_started_at) || since=''
  state=''
  [[ ! $since =~ ^[0-9TZ:-]+$ ]] || state=$(gh api "$run/jobs?per_page=100" --jq '
    [.jobs[]
     | select(.status != "completed" or .started_at >= "'"$since"'")
     | .name |= (split(" / ") | last)] as $mine
    | [$mine[] | select(.name | startswith("staging-checks ("))] as $checks
    | [($mine | map(select(.name == "preview-ready" and .status != "completed")) | length),
       ($mine | map(select(.name == "preview-ready")) | length),
       ($checks | length),
       ($checks | map(select(.status != "completed")) | length),
       ($checks | map(select(.status == "completed" and .conclusion != "success")) | length)]
    | map(tostring) | join(" ")') || state=''
  read -r gate_open gate_ran all open bad <<<"${state:-1 1 0 0 0}"
  if ((gate_open == 0 && open == 0 && (all > 0 || gate_ran == 0))); then
    echo "the $all checks of this attempt have finished after $(($(date +%s) - started)) s: the preview can go"
    if ((bad > 0)); then
      echo "::error::$bad of the $all checks did not pass (see those jobs). This job fails with them so that \"Re-run failed jobs\" builds the preview again for them."
      exit 3
    fi
    exit 0
  fi
  if (($(date +%s) - started >= limit)); then
    echo "::error::$open of $all checks were still running after $limit s: the preview is destroyed at its limit. Make the slowest check faster or split it into more shards (docs/deployment.md § Shards)."
    exit 1
  fi
  sleep "$pause"
done
