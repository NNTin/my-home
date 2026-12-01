#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
repo=$(cd "$scripts/../../../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat >"$work/photos.sh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >>"$PHOTOS_LOG"
dir=''
ids=()
shift 2
while [[ $# -gt 0 ]]; do
  case $1 in
    --dir) dir=$2 && shift 2 ;;
    --home) shift 2 ;;
    *) ids+=("$1") && shift ;;
  esac
done
for id in "${ids[@]}"; do printf 'webp' >"$dir/$id.webp"; done
STUB
cat >"$work/convert" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$CONVERT_LOG"
for last; do :; done
printf 'img' >"$last"
STUB
cat >"$work/identify" <<'STUB'
#!/usr/bin/env bash
for last; do :; done
case $last in
  *.png) echo "${FAKE_RESULT_SIZE:-1086 1448}" ;;
  *) echo "1920 2560" ;;
esac
STUB
cat >"$work/codex" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >>"$CODEX_LOG"
case ${1-} in
  --version) echo "codex-cli 0.0.0-fake" ;;
  app-server)
    while IFS= read -r line; do
      [[ $line == *'"id":2'* ]] || continue
      case ${FAKE_ACCOUNT:-ok} in
        ok) echo '{"id":2,"result":{"ordinaryUsageAllowed":true,"rateLimits":{"primary":{"usedPercent":10,"resetsAt":4102444800},"secondary":{"usedPercent":5,"resetsAt":4102448400},"rateLimitReachedType":null}}}' ;;
        reached) echo '{"id":2,"result":{"ordinaryUsageAllowed":false,"rateLimits":{"primary":{"usedPercent":100,"resetsAt":4102444800},"secondary":{"usedPercent":50,"resetsAt":4102448400},"rateLimitReachedType":"primary"}}}' ;;
      esac
      exit 0
    done
    ;;
  exec)
    last=''
    while [[ $# -gt 0 ]]; do
      [[ $1 != -o ]] || last=$2
      shift
    done
    cat >"$CODEX_STDIN"
    case ${FAKE_MODE:-ok} in
      ok)
        echo '{"type":"thread.started","thread_id":"thread-1"}'
        mkdir -p "$CODEX_HOME/generated_images/thread-1"
        printf 'png' >"$CODEX_HOME/generated_images/thread-1/exec-1.png"
        echo OK >"$last"
        ;;
      limit)
        echo '{"type":"thread.started","thread_id":"thread-2"}'
        echo '{"type":"error","message":"You have hit your usage limit. Upgrade to Pro or try again at Jan 1st, 2100 5:47 PM."}'
        exit 1
        ;;
      limit-no-time)
        echo '{"type":"error","message":"You have hit your usage limit."}'
        exit 1
        ;;
      limit-code)
        echo '{"type":"error","error":{"type":"usage_limit_reached"}}'
        exit 1
        ;;
      limit-rate)
        echo '{"type":"turn.failed","error":{"message":"rate_limit_exceeded"}}'
        exit 1
        ;;
      limit-http)
        echo 'error: 429 Too Many Requests' >&2
        exit 1
        ;;
      refused)
        echo '{"type":"thread.started","thread_id":"thread-3"}'
        echo 'REFUSED: not this one' >"$last"
        ;;
      nothing)
        echo '{"type":"thread.started","thread_id":"thread-4"}'
        echo OK >"$last"
        ;;
    esac
    ;;
esac
STUB
chmod +x "$work/photos.sh" "$work/convert" "$work/identify" "$work/codex"
export MY_HOME_PHOTOS_SH="$work/photos.sh" MY_HOME_CONVERT="$work/convert" MY_HOME_IDENTIFY="$work/identify"
export MY_HOME_CODEX="$work/codex" CODEX_HOME="$work/codex-home" TMPDIR="$work"
export PHOTOS_LOG="$work/photos.log" CONVERT_LOG="$work/convert.log" CODEX_LOG="$work/codex.log"
export CODEX_STDIN="$work/codex.stdin" MY_HOME_AI_IMAGES_PROBE_TIMEOUT=5
unset MY_HOME_CODEX_MODEL MY_HOME_AI_IMAGES_DAILY_CAP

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
lacks() { ! grep -qF -- "$2" <<<"$1"; }
empty_dir() { ! compgen -G "$1/*" >/dev/null; }
between() { (($1 >= $2 && $1 <= $3)); }
fresh() {
  export MY_HOME_AI_IMAGES_STATE="$work/state-$1"
  : >"$CODEX_LOG"
  : >"$CONVERT_LOG"
  : >"$CODEX_STDIN"
}
run() {
  code=0
  out=$("$scripts/ai-image.sh" "$@" 2>"$work/err") || code=$?
  err=$(cat "$work/err")
}
photo=aaaaaaaa-1111-2222-3333-444444444444
other=bbbbbbbb-1111-2222-3333-444444444444

fresh ok
run staging cleanup --dir "$work/out" "$photo"
check "cleanup exits 0" test "$code" -eq 0
check "cleanup prints the image in the given directory" has "$out" "$work/out/cleanup-"
check "the image exists" test -f "$out"
check "Codex's own copy is removed" test ! -e "$CODEX_HOME/generated_images/thread-1"
meta=$(cat "${out%.png}.json")
check "the metadata names the kind and the template" test "$(jq -r '.kind + " " + .template' <<<"$meta")" = "cleanup cleanup@1"
check "the metadata names the source photo as the base" test "$(jq -r '.sources[0] | .sourceId + " " + .role' <<<"$meta")" = "$photo base"
check "the metadata holds the size and the Codex version" test "$(jq -r '"\(.width)x\(.height) \(.generatorVersion)"' <<<"$meta")" = "1086x1448 codex-cli 0.0.0-fake"
log=$(cat "$CODEX_LOG")
check "Codex runs without a session file, the user's config or a writable sandbox" has "$log" "exec --ephemeral --skip-git-repo-check --ignore-user-config --sandbox read-only"
check "the source is attached as a JPEG" has "$log" "/src/$photo.jpg"
sent=$(cat "$CODEX_STDIN")
check "Codex is told to call the image tool once" has "$sent" "Call image_gen exactly once"
check "the source path is in the request" has "$sent" "/src/$photo.jpg\"]"
check "the cleanup prompt is in the request" has "$sent" "Primary request: Remove the mess from this room photo"
check "no placeholder is left in the request" lacks "$sent" "{{"
check "the attempt is recorded as ok" has "$(cat "$MY_HOME_AI_IMAGES_STATE/attempts.tsv")" $'cleanup\tok\tcleanup@1'
check "it says the image is neither uploaded nor approved" has "$err" "not uploaded and not approved"
run staging status
check "status says not blocked and counts the call" has "$out" "Codex calls in the last 24 hours: 1 of 20"
check "status shows Codex's own limits" has "$out" "5-hour window: 10 % used"

run staging cleanup "$photo" --keep "the bedding on the bed"
check "cleanup defaults to a new temp dir" has "$out" "$work/my-home-ai-images."
check "--keep adds a line to the prompt" has "$(cat "$CODEX_STDIN")" "Also keep unchanged: the bedding on the bed."

fresh refuse
run production cleanup "$photo"
check "production is refused" test "$code" -eq 1
run staging cleanup --dir "$repo/tmp-ai-images" "$photo"
check "a directory inside the repository is refused" test "$code" -eq 1
check "refused before creating anything in the repository" test ! -e "$repo/tmp-ai-images"
run staging cleanup "$photo" "$other"
check "cleanup takes one photo" test "$code" -eq 1
run staging cleanup "../etc/passwd"
check "a path is not a photo id" test "$code" -eq 1
run staging perspectives "$photo" --object "the person on the sofa"
check "a request about people is refused with exit 3" test "$code" -eq 3
run staging texture "$photo" --crop 600x600+900+1200 --material "the street outside"
check "a request about the location is refused with exit 3" test "$code" -eq 3
check "nothing was sent to Codex for a refused request" lacks "$(cat "$CODEX_LOG")" "exec"

fresh blocked
mkdir -p "$MY_HOME_AI_IMAGES_STATE"
echo '{"blockedUntil":4102444800,"estimated":false,"message":"usage limit"}' >"$MY_HOME_AI_IMAGES_STATE/limit.json"
run staging cleanup "$photo"
check "a recorded block exits 75" test "$code" -eq 75
check "the block names its end" has "$err" "Codex blocked until 2100-01-01T00:00:00Z"
check "no Codex process is started while blocked" test ! -s "$CODEX_LOG"
run staging status
check "status shows the block" has "$out" "blocked until 2100-01-01T00:00:00Z: usage limit"

fresh expired
mkdir -p "$MY_HOME_AI_IMAGES_STATE"
echo '{"blockedUntil":1000,"estimated":true,"message":"old"}' >"$MY_HOME_AI_IMAGES_STATE/limit.json"
run staging geometry "$photo"
check "a block in the past no longer blocks" test "$code" -eq 0
check "geometry sends its prompt" has "$(cat "$CODEX_STDIN")" "draw the room's geometry over it"

fresh cap
export MY_HOME_AI_IMAGES_DAILY_CAP=1
run staging geometry "$photo"
: >"$CODEX_LOG"
run staging geometry "$photo"
check "the daily cap exits 75" test "$code" -eq 75
check "the cap is named" has "$err" "daily cap reached (1 of 1"
check "no Codex process is started at the cap" test ! -s "$CODEX_LOG"
unset MY_HOME_AI_IMAGES_DAILY_CAP

fresh limit
FAKE_MODE=limit run staging cleanup "$photo"
check "a usage limit exits 75" test "$code" -eq 75
check "the reset time Codex gave is recorded" test "$(jq -r '.blockedUntil | todate | .[0:10]' "$MY_HOME_AI_IMAGES_STATE/limit.json")" = "2100-01-01"
check "a given reset time is not an estimate" test "$(jq -r '.estimated' "$MY_HOME_AI_IMAGES_STATE/limit.json")" = false
check "the attempt is recorded as rate_limited" has "$(cat "$MY_HOME_AI_IMAGES_STATE/attempts.tsv")" $'cleanup\trate_limited'
: >"$CODEX_LOG"
run staging cleanup "$photo"
check "the next request exits 75 too" test "$code" -eq 75
check "and is not sent" test ! -s "$CODEX_LOG"

fresh limit-no-time
before=$(date +%s)
FAKE_MODE=limit-no-time run staging cleanup "$photo"
check "a usage limit without a reset time exits 75" test "$code" -eq 75
blocked=$(jq -r '.blockedUntil' "$MY_HOME_AI_IMAGES_STATE/limit.json")
check "it blocks for an hour" between "$blocked" $((before + 3600)) $((before + 3700))
check "and marks the time as estimated" test "$(jq -r '.estimated' "$MY_HOME_AI_IMAGES_STATE/limit.json")" = true

for mode in limit-code limit-rate limit-http; do
  fresh "$mode"
  FAKE_MODE=$mode run staging cleanup "$photo"
  check "a limit worded as $mode exits 75" test "$code" -eq 75
  check "$mode records a block" test "$(jq -r '.estimated' "$MY_HOME_AI_IMAGES_STATE/limit.json")" = true
  check "$mode records the attempt as rate_limited" has "$(cat "$MY_HOME_AI_IMAGES_STATE/attempts.tsv")" $'cleanup\trate_limited'
  : >"$CODEX_LOG"
  run staging cleanup "$photo"
  check "after $mode the next request is not sent" test ! -s "$CODEX_LOG"
done

fresh account
FAKE_ACCOUNT=reached run staging cleanup "$photo"
check "a limit Codex's account reports exits 75" test "$code" -eq 75
check "its reset time is recorded" test "$(jq -r '.blockedUntil' "$MY_HOME_AI_IMAGES_STATE/limit.json")" = 4102444800
check "no generation is asked for" lacks "$(cat "$CODEX_LOG")" "exec"
fresh account-silent
FAKE_ACCOUNT=silent run staging cleanup "$photo"
check "unreadable account limits do not stop a request" test "$code" -eq 0

fresh codex-refused
FAKE_MODE=refused run staging cleanup "$photo"
check "a refusal by Codex exits 3" test "$code" -eq 3
check "the refusal is recorded" has "$(cat "$MY_HOME_AI_IMAGES_STATE/attempts.tsv")" $'cleanup\trefused'
FAKE_MODE=nothing run staging cleanup "$photo"
check "no image exits 1" test "$code" -eq 1
check "the failure is recorded as an error" has "$(cat "$MY_HOME_AI_IMAGES_STATE/attempts.tsv")" $'cleanup\terror'

fresh shape
FAKE_RESULT_SIZE="1448 1086" run staging cleanup --dir "$work/shape" "$photo"
check "a cleanup of another shape exits 4" test "$code" -eq 4
check "the rejected image is deleted" empty_dir "$work/shape"
check "the rejection is recorded" has "$(cat "$MY_HOME_AI_IMAGES_STATE/attempts.tsv")" $'cleanup\trejected-by-check'

fresh texture
run staging cleanup "$photo" --crop 600x600+900+1200
check "a crop is refused for another kind than texture" test "$code" -eq 1
check "nothing is sent for it" test ! -s "$CODEX_LOG"
run staging texture "$photo" --material "oak planks"
check "texture needs a crop" test "$code" -eq 1
run staging texture "$photo" --crop 600x600+900+1200
check "texture needs a material" test "$code" -eq 1
FAKE_RESULT_SIZE="1254 1254" run staging texture "$photo" --crop 600x600+900+1200 --material "oak planks"
check "texture exits 0" test "$code" -eq 0
check "only the crop is sent" has "$(cat "$CONVERT_LOG")" "-crop 600x600+900+1200 +repage"
check "the material is in the prompt" has "$(cat "$CODEX_STDIN")" "the surface's material only: oak planks,"
check "the crop is in the metadata" test "$(jq -r '.params.crop + " " + .sources[0].role' "${out%.png}.json")" = "600x600+900+1200 reference"
FAKE_RESULT_SIZE="1448 1086" run staging texture "$photo" --crop 600x600+900+1200 --material "oak planks"
check "a texture that is not square exits 4" test "$code" -eq 4

fresh perspectives
run staging perspectives "$photo"
check "perspectives needs the object" test "$code" -eq 1
run staging perspectives "$photo" --object "the white cabinet" --views front,below
check "an unknown view is rejected" test "$code" -eq 1
FAKE_RESULT_SIZE="1448 1086" run staging perspectives "$photo" "$other" --object "the white cabinet, without the machine on it" --views front,right,top
check "perspectives exits 0 with two photos" test "$code" -eq 0
sent=$(cat "$CODEX_STDIN")
check "both photos are attached" has "$sent" "/src/$other.jpg\"]"
check "the views are listed in reading order" has "$sent" "in reading order: FRONT, RIGHT, TOP."
check "the object is the subject" has "$sent" "Subject: the white cabinet, without the machine on it."
check "the kind is stored as perspective, with its views" test "$(jq -c '[.kind, .params.views, (.sources | length)]' "${out%.png}.json")" = '["perspective",["front","right","top"],2]'

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
