#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin"
cat >"$work/bin/gh" <<'STUB'
#!/usr/bin/env bash
[[ $STUB_ARTIFACTS != error ]] || exit 1
[[ $1 == api && $2 == repos/o/r/actions/runs/42/artifacts* && $3 == --paginate ]] || exit 2
printf '%s\n' "$STUB_ARTIFACTS"
STUB
chmod +x "$work/bin/gh"

pass=0 fail=0
check() {
  local name=$1
  shift
  if "$@"; then
    pass=$((pass + 1))
    echo "ok    $name"
  else
    fail=$((fail + 1))
    echo "FAIL  $name"
  fi
}

artifact() { printf '{"name":"%s","expired":%s}' "$1" "${2:-false}"; }
listing() {
  local IFS=,
  printf '{"total_count":%s,"artifacts":[%s]}' "$#" "$*"
}
sha=abc123
shard() { artifact "visual-diff-$sha-shard-$1-of-4" "${2:-false}"; }

run() {
  rm -f "$work/output"
  code=0
  env PATH="$work/bin:$PATH" GITHUB_OUTPUT="$work/output" GITHUB_REPOSITORY=o/r RUN_ID=42 REVISION=$sha \
    "$@" "$scripts/visual-diff-shards.sh" >"$work/out" 2>&1 || code=$?
}
outputs() { [[ $(cat "$work/output") == "$1" ]]; }

run RUN_ATTEMPT=1 STUB_ARTIFACTS="$(listing "$(shard 1)" "$(shard 2)" "$(artifact other-thing)")"
check 'shards present in the first attempt: merges' outputs $'merge=true\nname=visual-diff-abc123'
check 'and exits 0' test "$code" -eq 0

run RUN_ATTEMPT=2 STUB_ARTIFACTS="$(listing "$(shard 3)")"
check 'a rerun that uploaded one shard: merges it under the attempt name' outputs $'merge=true\nname=visual-diff-abc123-attempt-2'

run RUN_ATTEMPT=2 STUB_ARTIFACTS="$(listing "$(artifact "visual-diff-$sha")" "$(artifact docker.build)")"
check 'a rerun of the failed jobs with the shards already merged and deleted: nothing to merge' outputs $'merge=false\nname=visual-diff-abc123-attempt-2'
check 'and exits 0, the step after it still runs' test "$code" -eq 0

run RUN_ATTEMPT=2 STUB_ARTIFACTS="$(listing "$(shard 1 true)")"
check 'an expired shard is not there' outputs $'merge=false\nname=visual-diff-abc123-attempt-2'

run STUB_ARTIFACTS="$(listing "$(artifact "visual-diff-other-shard-1-of-4")")"
check 'another commit'"'"'s shard is not there, and no attempt means the first' outputs $'merge=false\nname=visual-diff-abc123'

run RUN_ATTEMPT=1 STUB_ARTIFACTS=error
check 'artifacts that cannot be listed fail' test "$code" -eq 1
check 'with an error naming the run' grep -q '::error::the artifacts of run 42 could not be listed' "$work/out"

help_text=$("$scripts/visual-diff-shards.sh" --help)
check '--help says what it writes' grep -q 'merge=true' <<<"$help_text"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
