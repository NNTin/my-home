#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

pass=0 fail=0
check() {
  local name=$1 want=$2
  shift 2
  local code=0
  "$@" >/dev/null 2>&1 || code=$?
  if [[ $code -eq $want ]]; then
    pass=$((pass + 1))
    echo "ok    $name"
  else
    fail=$((fail + 1))
    echo "FAIL  $name (exit $code, wanted $want)"
  fi
}

check 'a fixed wait is no option: it waits for the view instead' 2 "$scripts/screenshot.sh" staging --wait 6000
check 'the pad walks a distance or a turn, not a time' 1 "$scripts/screenshot.sh" staging --pad 0,-44,2000
check 'a key is held for a distance or a turn, not a time' 1 "$scripts/screenshot.sh" staging --key w,1500
check 'an amount has a unit the figure can reach' 1 "$scripts/screenshot.sh" staging --key q,45s
help=$("$scripts/screenshot.sh" --help)
if grep -q -- '--pad DX,DY,AMOUNT' <<<"$help" && ! grep -q -- '--wait' <<<"$help"; then
  pass=$((pass + 1))
  echo "ok    the help names the amounts and no wait"
else
  fail=$((fail + 1))
  echo "FAIL  the help names the amounts and no wait"
fi

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
