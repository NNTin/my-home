#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat >"$work/curl" <<'STUB'
#!/usr/bin/env bash
[[ ${*: -1} == https://env.example/api/health/live ]] || exit 2
reads=$(cat "$STUB_DIR/reads" 2>/dev/null || echo 0)
echo $((reads + 1)) >"$STUB_DIR/reads"
read -r -a answers <<<"$STUB_ANSWERS"
answer=${answers[$((reads < ${#answers[@]} ? reads : ${#answers[@]} - 1))]}
[[ $answer != down ]] || exit 22
IFS=/ read -r commit release <<<"$answer"
printf '{"status":"ok","commit":"%s"%s}\n' "$commit" "${release:+,\"release\":\"$release\"}"
STUB
chmod +x "$work/curl"
export CURL="$work/curl" STUB_DIR="$work" WAIT_SLEEP=0 WAIT_TRIES=5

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

run() {
  rm -f "$work/reads"
  code=0
  STUB_ANSWERS=$1 "$scripts/wait-for-release.sh" env.example abc 0.1.0-staging.9.2 >"$work/out" 2>&1 || code=$?
}
reads() { [[ $(cat "$work/reads") -eq $1 ]]; }

run 'abc/0.1.0-staging.9.2+51c71a2e5d00'
check 'the build metadata Flux adds to the chart version is not compared' test "$code" -eq 0
check 'and the output names the release as it runs' grep -q 'as release 0.1.0-staging.9.2$' "$work/out"

run 'abc/0.1.0-staging.9.2'
check 'a rollout that is there passes at once' test "$code" -eq 0
check 'after one read' reads 1
check 'and says what runs' grep -q 'https://env.example runs abc as release 0.1.0-staging.9.2' "$work/out"

run 'abc/0.1.0-staging.9 abc/0.1.0-staging.9 abc/0.1.0-staging.9.2'
check 'the commit it already runs is not enough, the release is waited for' test "$code" -eq 0
check 'it read until the release came' reads 3

run 'old/0.1.0-staging.8 down abc/0.1.0-staging.9.2'
check 'another commit and an answer that fails are waited for' test "$code" -eq 0

run 'abc'
check 'an api that states no release (an older chart) is not a rollout' test "$code" -eq 1
check 'it names the release it waited for' grep -q 'did not roll out release 0.1.0-staging.9.2 of abc' "$work/out"
check 'after every try' reads 5

run 'abc/0.1.0-staging.9.2 abc/0.1.0-staging.10'
check 'a first read that is right passes, whatever comes after' test "$code" -eq 0

run 'other/0.1.0-staging.9.2'
check 'the release of another commit is not this commit' test "$code" -eq 1

check 'two arguments are a usage error' test "$("$scripts/wait-for-release.sh" a b >/dev/null 2>&1 || echo $?)" -eq 2
check '--help says what it waits for' grep -q 'states both' <("$scripts/wait-for-release.sh" --help)

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
