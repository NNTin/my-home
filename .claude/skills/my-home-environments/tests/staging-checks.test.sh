#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat >"$work/site-curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
if [[ $2 == /cdn-cgi/trace ]]; then
  [[ ${STUB_COLO-FRA} != down ]] || exit 22
  printf 'fl=1f1\nh=home-staging.nntin.xyz\ncolo=%s\nhttp=http/2\n' "${STUB_COLO-FRA}"
  exit 0
fi
printf '%s\n' "$1" >>"$STUB_DIR/site-envs"
if [[ $2 == /release.txt ]]; then
  read -r -a pages <<<"${STUB_PAGE_RELEASES:-}"
  reads=$(cat "$STUB_DIR/release-reads" 2>/dev/null || echo 0)
  echo $((reads + 1)) >"$STUB_DIR/release-reads"
  [[ ${#pages[@]} -eq 0 ]] || printf '%s\n' "${pages[$((reads < ${#pages[@]} ? reads : ${#pages[@]} - 1))]}"
  exit 0
fi
count=calls list=$STUB_COMMITS
[[ $2 != /commit.txt ]] || count=page-calls list=${STUB_PAGES:-$STUB_COMMITS}
calls=$(cat "$STUB_DIR/$count" 2>/dev/null || echo 0)
echo $((calls + 1)) >"$STUB_DIR/$count"
read -r -a commits <<<"$list"
at=$((calls < ${#commits[@]} ? calls : ${#commits[@]} - 1))
if [[ $2 == /commit.txt ]]; then
  [[ ${commits[$at]} != down ]] || exit 22
  printf '%s\n' "${commits[$at]}"
else
  read -r -a apis <<<"${STUB_API_RELEASES:-}"
  release=''
  [[ ${#apis[@]} -eq 0 ]] || release=${apis[$((calls < ${#apis[@]} ? calls : ${#apis[@]} - 1))]}
  printf '{"commit":"%s"%s}\n' "${commits[$at]}" "${release:+,\"release\":\"$release\"}"
fi
STUB
cat >"$work/smoke" <<'STUB'
#!/usr/bin/env bash
echo "$*" >"$STUB_DIR/args"
echo "${SITE_EDGE_LOCATION-unset}" >"$STUB_DIR/edge"
printf '%s\n' "$1" >>"$STUB_DIR/site-envs"
[[ $* != *--shard* ]] || echo "shard  mobile ${*: -1}: 2 of 7 parts: layout, views-phone"
[[ -z ${CHECK_NAMES:-} ]] || printf 'ok\tthe view is on screen\n' >>"$CHECK_NAMES"
echo "ok    the view is on screen"
echo "ok    nothing is drawn while idle"
echo "time  layout 12.5 s"
[[ ${STUB_SMOKE_EXIT:-0} -eq 0 ]] || echo "FAIL  the sheet opens"
exit "${STUB_SMOKE_EXIT:-0}"
STUB
cat >"$work/visual-diff.sh" <<'STUB'
#!/usr/bin/env bash
if [[ $1 != compare ]]; then
  echo "$*" >>"$STUB_DIR/shoots"
  echo "time  default 30.0 s"
  exit 0
fi
cat "$STUB_TABLE"
grep -q DIFFERS "$STUB_TABLE" && exit 5
exit 0
STUB
cat >"$work/seed.sh" <<'STUB'
#!/usr/bin/env bash
calls=$(cat "$STUB_DIR/seed-calls" 2>/dev/null || echo 0)
echo $((calls + 1)) >"$STUB_DIR/seed-calls"
printf '%s\n' "$*" >>"$STUB_DIR/seed-args"
read -r -a seeds <<<"${STUB_SEEDS:-same}"
at=$((calls < ${#seeds[@]} ? calls : ${#seeds[@]} - 1))
printf '{"placements":"%s"}\n' "${seeds[$at]}"
STUB
cp "$work/smoke" "$work/walk-smoke.sh"
cp "$work/smoke" "$work/camera-smoke.sh"
cp "$work/smoke" "$work/compass-smoke.sh"
cp "$work/smoke" "$work/light-smoke.sh"
cp "$work/smoke" "$work/mobile-smoke.sh"
cp "$work/smoke" "$work/catalog-smoke.sh"
cp "$work/smoke" "$work/mcp.sh"
cp "$work/smoke" "$work/mcp-app-smoke.sh"
chmod +x "$work"/site-curl "$work"/*.sh
export SITE_CURL="$work/site-curl" STAGING_CHECKS_SCRIPTS="$work" STUB_DIR="$work" STUB_TABLE="$work/table.md"
export STAGING_SETTLE_TRIES=3 STAGING_SETTLE_SLEEP=0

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
  local commits=$1
  shift
  rm -f "$work/calls" "$work/page-calls" "$work/release-reads" "$work/seed-calls" "$work/seed-args" "$work/site-envs" "$work/summary" "$work/args" "$work/shoots"
  code=0
  STUB_COMMITS=$commits GITHUB_STEP_SUMMARY="$work/summary" \
    "$scripts/staging-checks.sh" "$@" --out "$work/shots" >"$work/out" 2>&1 || code=$?
}

run 'abc abc' walk abc
check 'a smoke that passes on the commit passes' test "$code" -eq 0
check 'the summary says what passed and on which commit' grep -q 'walk on staging at abc: passed' "$work/summary"
check 'the summary counts the checks' grep -q '^2 checks passed' "$work/summary"
check 'the smoke output is printed' grep -q 'nothing is drawn while idle' "$work/out"
check 'the summary lists the time of each part' grep -q '^| layout | 12.5 |' "$work/summary"
check 'and of the whole check' grep -Eq '^\| walk \| [0-9]+\.[0-9] \|' "$work/summary"

STUB_SMOKE_EXIT=1 run 'abc abc' mobile abc
check 'a smoke that fails fails the check' test "$code" -eq 1
check 'the summary names the failed check' grep -q -- '- FAIL  the sheet opens' "$work/summary"

run 'abc abc' walk abc
check "it says which of Cloudflare's locations serves this machine" grep -qx "edge  staging is served to this machine by Cloudflare's location FRA" "$work/out"
check 'and tells the check, for a request that gets no answer' grep -qx FRA "$work/edge"
STUB_COLO=down run 'abc abc' walk abc
check 'a location that cannot be read fails nothing' test "$code" -eq 0
check 'it is then not known' grep -qx "edge  staging is served to this machine by Cloudflare's location not known" "$work/out"
check 'for the check too' grep -qx 'not known' "$work/edge"
STUB_COLO='<b>x</b>' run 'abc abc' walk abc
check 'nor is anything else than a location taken for one' grep -qx 'not known' "$work/edge"

run 'abc abc' mcp abc
check 'the mcp check is one of the checks' test "$code" -eq 0
check 'it runs mcp.sh check on staging' grep -qx 'staging check' "$work/args"
check 'its summary says what passed' grep -q 'mcp on staging at abc: passed' "$work/summary"
run 'abc abc' mcp abc --shard 1/2
check 'the mcp check is not sharded' test "$code" -eq 1
run 'abc abc' mcp-app abc
check 'the mcp-app check is one of the checks' test "$code" -eq 0
check 'it runs mcp-app-smoke.sh on staging, with a screenshot of its own' grep -qE '^staging --out .*/mcp-app\.png$' "$work/args"
check 'its summary says what passed' grep -q 'mcp-app on staging at abc: passed' "$work/summary"
run 'abc abc' mcp-app abc --shard 1/2
check 'the mcp-app check is not sharded' test "$code" -eq 1

run 'abc abc' catalog abc
check 'the catalogue smoke is one of the checks' test "$code" -eq 0
check 'its summary says what passed' grep -q 'catalog on staging at abc: passed' "$work/summary"
run 'old old' catalog abc
check 'the catalogue smoke is not counted on another commit either (exit 6)' test "$code" -eq 6

run 'old old' walk abc
check 'staging on another commit before the check: not counted (exit 6)' test "$code" -eq 6
check 'the smoke did not run' test "$(grep -c 'the view is on screen' "$work/out")" -eq 0
check 'the summary says another deploy came first' grep -q 'another deploy came first' "$work/summary"

run 'abc new' mobile abc
check 'a deploy during the check: not counted (exit 6)' test "$code" -eq 6

STAGING_RELEASE=0.1.0-staging.9+51c71a2e5d00 STUB_API_RELEASES='0.1.0-staging.9+aaaaaaaaaaaa' STUB_PAGE_RELEASES='0.1.0-staging.9+aaaaaaaaaaaa' run 'abc abc' walk abc
check 'a redeploy of the commit staging runs, the same chart version with another digest, not rolled out yet: not counted (exit 6)' test "$code" -eq 6
check 'the summary names the release it waits for and the one it saw' grep -q 'release 0.1.0-staging.9+aaaaaaaaaaaa (its page: 0.1.0-staging.9+aaaaaaaaaaaa) before the check, not abc (release 0.1.0-staging.9+51c71a2e5d00)' "$work/summary"
check 'the smoke did not run' test "$(grep -c 'the view is on screen' "$work/out")" -eq 0

STAGING_RELEASE=0.1.0-staging.9+51c71a2e5d00 STUB_API_RELEASES='0.1.0-staging.9+aaaaaaaaaaaa 0.1.0-staging.9+51c71a2e5d00' STUB_PAGE_RELEASES='0.1.0-staging.9+aaaaaaaaaaaa 0.1.0-staging.9+aaaaaaaaaaaa 0.1.0-staging.9+51c71a2e5d00' STAGING_SETTLE_TRIES=6 run 'abc abc' walk abc
check 'the check waits for the api and the page to roll out the release' test "$code" -eq 0

STAGING_RELEASE=0.1.0-staging.9+51c71a2e5d00 STUB_API_RELEASES='0.1.0-staging.9+51c71a2e5d00' STUB_PAGE_RELEASES='0.1.0-staging.9+51c71a2e5d00 0.1.0-staging.9+dddddddddddd' run 'abc abc' walk abc
check 'a newer release during the check: not counted (exit 6)' test "$code" -eq 6

STUB_API_RELEASES='0.1.0-staging.1' STUB_PAGE_RELEASES='0.1.0-staging.1' run 'abc abc' walk abc
check 'without STAGING_RELEASE the release is not looked at' test "$code" -eq 0

printf '| View | Result | Detail |\n| --- | --- | --- |\n| default | identical | sha256 1 |\n| orbit-180 | DIFFERS | 9 pixels |\n' >"$work/table.md"
run 'abc abc' visual-diff abc
check 'two identical shoots pass, orbit-180 may differ' test "$code" -eq 0
check 'the summary holds the table' grep -q '^| default | identical' "$work/summary"
both_shoots_timed() { grep -q '^| first/default | 30.0 |' "$1" && grep -q '^| second/default | 30.0 |' "$1"; }
check 'the time of each view is named after its shoot' both_shoots_timed "$work/summary"

printf '| View | Result | Detail |\n| --- | --- | --- |\n| default | DIFFERS | 3 pixels |\n| orbit-180 | identical | sha256 2 |\n' >"$work/table.md"
run 'abc abc' visual-diff abc
check 'any other view that differs between the shoots fails' test "$code" -eq 1

printf '| View | Result | Detail |\n| --- | --- | --- |\n| default | DIFFERS | 128 pixels |\n' >"$work/table.md"
STUB_SEEDS='before moved' run 'abc abc' visual-diff abc
check 'placements edited on staging during the shoots: not counted (exit 6), not failed' test "$code" -eq 6
check 'the summary says the data changed' grep -q 'someone edited them there' "$work/summary"
run 'abc abc' walk abc
check 'a smoke does not read the seed' test ! -e "$work/seed-calls"

: >"$work/table.md"
run 'abc abc' visual-diff abc
check 'a comparison without a table fails' test "$code" -eq 1

run 'abc abc' mobile abc --shard 2/4
check 'a shard passes on the commit' test "$code" -eq 0
check 'the smoke runs that shard' grep -q -- '--shard 2/4' "$work/args"
check 'the summary names the check and the shard' grep -q '^### mobile 2/4 on staging at abc: passed' "$work/summary"
check 'and what the shard ran' grep -q '^Shard: mobile 2/4: 2 of 7 parts: layout, views-phone' "$work/summary"
check 'its time is named after the shard' grep -q '^| mobile/2/4 | ' "$work/summary"
check 'the names of its checks are kept' grep -q $'^ok\tthe view is on screen$' "$work/shots/mobile.names"
run 'abc abc' mobile abc
unsharded() { ! grep -q -- --shard "$1"; }
check 'without a shard the smoke runs everything' unsharded "$work/args"
check 'and the summary names the check alone' grep -q '^### mobile on staging at abc: passed' "$work/summary"
run 'abc new' catalog abc --shard 1/2
check 'a shard during a deploy: not counted (exit 6)' test "$code" -eq 6
check 'its summary names the shard' grep -q '^### catalog 1/2 on staging: not counted' "$work/summary"
printf '| View | Result | Detail |\n| --- | --- | --- |\n| steep | identical | sha256 1 |\n' >"$work/table.md"
run 'abc abc' visual-diff abc --shard 3/4
check 'a visual-diff shard passes' test "$code" -eq 0
check 'it reads the seed as text, without the geometry check a runner cannot run' \
  test "$(sort -u "$work/seed-args")" = 'staging export --unchecked'
both_shoots_sharded() { [[ $(grep -c -- '--shard 3/4' "$1") -eq 2 ]]; }
check 'both shoots of a visual-diff shard take the same shard' both_shoots_sharded "$work/shoots"
STUB_SEEDS='before moved' run 'abc abc' visual-diff abc --shard 3/4
check 'its data edited meanwhile: not counted (exit 6)' test "$code" -eq 6
check 'that summary names the shard' grep -q '^### visual-diff 3/4 on staging: not counted' "$work/summary"
for bad in 0/4 5/4 2 a/b; do
  code=0
  "$scripts/staging-checks.sh" mobile abc --shard "$bad" >/dev/null 2>&1 || code=$?
  check "the shard '$bad' is a usage error" test "$code" -eq 1
done
code=0
"$scripts/staging-checks.sh" walk abc --shard 1/2 >/dev/null 2>&1 || code=$?
check 'walk is not sharded' test "$code" -eq 1
code=0
"$scripts/staging-checks.sh" camera abc --shard 1/2 >/dev/null 2>&1 || code=$?
check 'camera is not sharded' test "$code" -eq 1

run 'abc abc' camera abc
check 'the camera check runs camera-smoke and passes on the commit' test "$code" -eq 0
check 'its summary names it' grep -q 'camera on staging at abc: passed' "$work/summary"
check 'its screenshot is named for it' grep -q -- '--out .*/camera.png' "$work/args"

code=0
"$scripts/staging-checks.sh" compass abc --shard 1/2 >/dev/null 2>&1 || code=$?
check 'compass is not sharded' test "$code" -eq 1
run 'abc abc' compass abc
check 'the compass check runs compass-smoke and passes on the commit' test "$code" -eq 0
check 'its summary names it' grep -q 'compass on staging at abc: passed' "$work/summary"
check 'its screenshot is named for the compass' grep -q -- '--out .*/compass.png' "$work/args"
code=0
run 'abc abc' light abc --shard 2/3
check 'a shard of the light check is handed on to light-smoke' test "$code" -eq 0
check 'with the environment before it' grep -qx 'staging --shard 2/3' "$work/args"
check 'its summary names the shard' grep -q 'light 2/3 on staging at abc: passed' "$work/summary"
run 'abc abc' light abc
check 'the light check runs light-smoke and passes on the commit' test "$code" -eq 0
check 'its summary names it' grep -q 'light on staging at abc: passed' "$work/summary"
check 'it is given the environment and nothing else' grep -qx 'staging' "$work/args"
STUB_SMOKE_EXIT=1 run 'abc abc' light abc
check 'a light smoke that fails fails the check' test "$code" -eq 1
run 'abc def' light abc
check 'a light check on another commit is not counted' test "$code" -eq 6

STUB_PAGES='old old abc abc' run 'abc abc' walk abc
check 'a page that still runs the commit before is waited for, and the check then counts' test "$code" -eq 0
check 'the smoke ran only once the page had caught up' test "$(cat "$work/page-calls")" -eq 4
check 'and the api was read each time with it' test "$(cat "$work/calls")" -eq 4
STUB_PAGES='down abc abc' run 'abc abc' walk abc
check 'a page that does not answer yet is waited for' test "$code" -eq 0
run 'old abc abc' walk abc
check 'an api that still runs the commit before is waited for' test "$code" -eq 0
STUB_PAGES='old old old old' run 'abc abc' walk abc
check 'a page that never runs the commit is not counted' test "$code" -eq 6
check 'the smoke did not run against it' test ! -e "$work/args"
check 'the wait is bounded by STAGING_SETTLE_TRIES' test "$(cat "$work/page-calls")" -eq 3
check 'the summary names the page it found' grep -q 'its page: old) before the check, not abc' "$work/summary"
STUB_PAGES='abc old' run 'abc abc' walk abc
check 'a page that changes during the check is not counted' test "$code" -eq 6
check 'and is not waited for afterwards' test "$(cat "$work/page-calls")" -eq 2
STUB_PAGES='<!doctypehtml><html> abc' STAGING_SETTLE_TRIES=1 run 'abc abc' walk abc
check 'a build whose page states no commit is not counted' test "$code" -eq 6

run 'abc abc' walk abc
check 'without CHECK_ENV everything is asked of staging' test "$(sort -u "$work/site-envs")" = staging
CHECK_ENV=preview run 'abc abc' visual-diff abc
check 'CHECK_ENV=preview passes on the preview' test "$code" -eq 0
check 'and asks the commit, the pages, the smoke and the seed of the preview only' \
  test "$(sort -u "$work/site-envs" "$work/seed-args" | cut -d' ' -f1 | sort -u)" = preview
check 'and its summary names the preview' grep -q 'visual-diff on preview at abc: passed' "$work/summary"
CHECK_ENV=production run 'abc abc' walk abc
check 'CHECK_ENV=production is refused: the checks never run on production' test "$code" -eq 1

code=0
"$scripts/staging-checks.sh" gallery abc >/dev/null 2>&1 || code=$?
check 'an unknown check is a usage error' test "$code" -eq 1

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
