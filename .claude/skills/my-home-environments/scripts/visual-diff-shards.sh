#!/usr/bin/env bash
set -uo pipefail

usage_text() {
  cat <<'USAGE'
visual-diff-shards.sh

Whether the job `staging-checks-result` of .github/workflows/ci.yml has visual-diff shard artifacts to merge, and the
name of the merged artifact, in the environment:
  RUN_ID, GITHUB_REPOSITORY  the run whose artifacts to list (gh api; GH_TOKEN)
  REVISION                   the commit the shards are named after: visual-diff-<REVISION>-shard-<n>-of-<m>
  RUN_ATTEMPT                the attempt of the run (1 when unset)
Writes to GITHUB_OUTPUT (stdout without it):
  merge=true   when at least one shard artifact exists, false when none does: a rerun of the failed jobs only uploads
               the shards that ran again, and the first attempt deleted the others after merging them
  name=        visual-diff-<REVISION> in the first attempt, visual-diff-<REVISION>-attempt-<n> in a later one, so a
               later merge never meets the artifact the first attempt made
Exit 0 whenever the artifacts could be listed, 1 when they could not.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

out() {
  if [[ -n ${GITHUB_OUTPUT:-} ]]; then cat >>"$GITHUB_OUTPUT"; else cat; fi
}

prefix="visual-diff-${REVISION:?REVISION is the commit the shards are named after}"
attempt=${RUN_ATTEMPT:-1}
name=$prefix
[[ $attempt -le 1 ]] || name="$prefix-attempt-$attempt"

listed=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN_ID/artifacts?per_page=100" --paginate) || {
  echo "::error::the artifacts of run $RUN_ID could not be listed"
  exit 1
}
count=$(jq -s --arg prefix "$prefix" \
  '[.[].artifacts[] | select(.expired == false and (.name | test("^" + $prefix + "-shard-[0-9]+-of-[0-9]+$")))] | length' \
  <<<"$listed") || {
  echo "::error::the artifacts of run $RUN_ID could not be read"
  exit 1
}

if [[ ${count:-0} -gt 0 ]]; then
  echo "$count visual-diff shard artifacts to merge into $name"
  printf 'merge=true\nname=%s\n' "$name" | out
else
  echo "no visual-diff shard artifacts in this run: nothing to merge (a rerun of the failed jobs, or no shard uploaded)"
  printf 'merge=false\nname=%s\n' "$name" | out
fi
