#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
command -v convert >/dev/null 2>&1 || {
  echo "FAIL structure-check.test.sh needs ImageMagick (convert): install it, the check cannot be tested without"
  exit 1
}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export TMPDIR="$work"

room=(-stroke black -strokewidth 4 -fill none
  -draw "line 0,700 300,500" -draw "line 300,500 700,500" -draw "line 700,500 1000,720"
  -draw "line 300,500 300,80" -draw "line 700,500 700,60" -draw "rectangle 400,150 600,350"
  -fill gray60 -draw "rectangle 720,560 900,800")
mess=(-fill gray30 -draw "circle 200,800 260,830" -draw "circle 500,700 560,740"
  -draw "rectangle 350,820 480,900" -draw "circle 620,880 650,930" -fill gray80 -draw "rectangle 100,600 180,650")
convert -size 1000x1000 xc:gray90 "${room[@]}" "${mess[@]}" "$work/photo.png"
convert -size 1000x1000 xc:gray92 "${room[@]}" -resize 800x800 "$work/clean.png"
convert "$work/clean.png" -distort ScaleRotateTranslate '0,0 1 0 6,-5' "$work/near.png"
convert "$work/clean.png" -distort ScaleRotateTranslate '400,400 1.15 8' "$work/moved.png"
convert -size 800x800 xc:gray90 -stroke black -strokewidth 4 -fill none \
  -draw "line 0,300 800,420" -draw "line 150,0 220,800" -draw "circle 560,600 560,720" "$work/other.png"
convert -size 800x800 xc:gray90 "$work/blank.png"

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
has() { grep -qF -- "$2" <<<"$1"; }
judge() {
  code=0
  out=$("$scripts/structure-check.sh" "$work/photo.png" "$work/$1.png" 2>&1) || code=$?
}

judge clean
check "the room without its mess, at another size, keeps the structure" test "$code" -eq 0
check "it prints the score and the minimum" has "$out" "structure 1.00 minimum 0.60"
judge near
check "edges a few pixels off still keep it" test "$code" -eq 0
judge moved
check "a room drawn larger and turned is rejected with exit 4" test "$code" -eq 4
judge other
check "another room is rejected" test "$code" -eq 4
judge blank
check "an empty image is rejected" test "$code" -eq 4
MY_HOME_AI_IMAGES_STRUCTURE_MIN=0.01 judge moved
check "the minimum can be set" test "$code" -eq 0
code=0
"$scripts/structure-check.sh" "$work/photo.png" "$work/missing.png" >/dev/null 2>&1 || code=$?
check "a missing image is an error, not a verdict" test "$code" -eq 1
code=0
"$scripts/structure-check.sh" "$work/photo.png" >/dev/null 2>&1 || code=$?
check "one image is a usage error" test "$code" -eq 2
check "nothing is left in the temp directory" test -z "$(find "$work" -name 'my-home-structure.*')"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
