#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat >"$work/site-curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >>"$STUB_LOG"
case "$2" in
  /api/homes) echo '{"items":[{"id":"home"}]}' ;;
  */seed) if [[ " $* " == *" -X PUT "* ]]; then echo '{"homes":[],"typeNotes":{}}'; else cat "$STUB_SEED"; fi ;;
  *) echo '{}' ;;
esac
STUB
chmod +x "$work/site-curl"
cat >"$work/seed-check" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf 'check %s\n' "$*" >>"$STUB_LOG"
[[ -z ${STUB_REFUSED-} ]] || { echo "$STUB_REFUSED" >&2 && exit 1; }
STUB
chmod +x "$work/seed-check"
cd "$scripts/../../../.."
printf '{\n  "schemaVersion": 1,\n  "homeId": "home",\n  "placements": []\n}\n' >"$work/git.json"
cp "$work/git.json" "$work/env.json"
export SITE_CURL="$work/site-curl" SEED_CHECK="$work/seed-check" STUB_LOG="$work/log" STUB_SEED="$work/env.json"

pass=0 fail=0
check() {
  local name=$1
  shift
  if "$@"; then
    pass=$((pass + 1))
    printf 'ok    %s\n' "$name"
  else
    fail=$((fail + 1))
    printf 'FAIL  %s\n' "$name"
  fi
}
logged() { grep -qF -- "$1" "$STUB_LOG"; }
fails() { ! "$@" 2>/dev/null; }
reset() { : >"$STUB_LOG"; }
s="$scripts/seed.sh"

reset
out=$("$s" staging export)
check "export prints the environment's seed as is" test "$out" = "$(cat "$work/env.json")"
check "export reads the first home's seed" logged 'staging /api/homes/home/seed -H X-My-Home-Actor: agent'
check "export checks the geometry of what it exported" logged 'check --seed '
check "export checks it against the home in git" logged "--home $PWD/data/homes/home.json"

reset
code=0
out=$(STUB_REFUSED='souterrain-chair-1 (furniture.chair), wall: The chair stands in the wall w' \
  "$s" staging export 2>"$work/err") || code=$?
check "export: a refused placement exits 6" test "$code" = 6
check "export still prints the seed when a placement is refused" test "$out" = "$(cat "$work/env.json")"
check "export prints the finding on stderr" grep -qF 'souterrain-chair-1 (furniture.chair), wall:' "$work/err"
check "export says what to do" grep -qF 'did not pass the geometry check' "$work/err"

reset
out=$(STUB_REFUSED=refused "$s" staging export --unchecked)
check "export --unchecked prints the seed and runs no check" test "$out" = "$(cat "$work/env.json")"
check "export --unchecked runs no check" fails logged 'check --seed'
code=0
out=$(SEED_CHECK='' PATH=/usr/bin:/bin "$s" staging export 2>"$work/err") || code=$?
check "export without pnpm exits 6: unchecked is not passed" test "$code" = 6
check "export without pnpm says so" grep -qF 'pnpm is not installed here' "$work/err"

reset
"$s" staging export --home elsewhere >/dev/null 2>"$work/err"
check "export of a home that is not in git says the geometry is not checked" grep -qF 'geometry not checked' "$work/err"
check "export of a home that is not in git runs no check" fails logged 'check --seed'

reset
"$s" staging diff --file "$work/git.json" 2>"$work/err"
check "diff: no drift exits 0" grep -q 'no drift' "$work/err"
printf '{\n  "schemaVersion": 1,\n  "homeId": "home",\n  "placements": [1]\n}\n' >"$work/env.json"
code=0
"$s" production diff --home home --file "$work/git.json" >"$work/out" 2>&1 || code=$?
check "diff: drift exits 5" test "$code" = 5
check "diff shows the environment's lines with +" grep -qF '+  "placements": [1]' "$work/out"
check "diff names the environment" grep -qF '+++ production: /api/homes/home/seed' "$work/out"
check "diff needs the git file" fails "$s" staging diff --file "$work/nope.json"

reset
check "import is refused without --allow-write" fails "$s" staging import --file "$work/git.json"
check "a refused import sends nothing" test ! -s "$STUB_LOG"
"$s" staging import --allow-write --file "$work/git.json" >/dev/null
check "import puts the file" logged "staging /api/homes/home/seed -H X-My-Home-Actor: agent -X PUT --json @$work/git.json"
check "a command is required" fails "$s" staging --home home
check "unknown commands are refused" fails "$s" staging purge

reset
out=$(PREVIEW_HOST=pr-1-1-ci.example.org "$s" preview export --unchecked)
check "the preview is an environment once PREVIEW_HOST names its host" test "$out" = "$(cat "$work/env.json")"
check "and is asked as the preview" logged 'preview /api/homes/home/seed'
"$s" preview export --unchecked >/dev/null 2>"$work/err" && code=0 || code=$?
check "without PREVIEW_HOST the preview is refused" test "$code" = 1
check "and the message says what to set" grep -qF 'set PREVIEW_HOST' "$work/err"

check "seed.sh sends no DELETE" fails grep -qE -- '-X +DELETE' "$s"
check "seed.sh never touches photos" fails grep -qE -- '/photos[/?"]|/photo-requests|/purge' "$s"

printf '%d passed, %d failed\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
