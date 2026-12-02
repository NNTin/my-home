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
for id in "${ids[@]}"; do
  printf 'webp' >"$dir/$id.webp"
  echo '{"image":{"width":1920,"height":2560},"pose":{"position":{"x":1,"y":-1,"z":2},"yaw":0.5,"pitch":0}}' >"$dir/$id.json"
done
STUB
cat >"$work/site-curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >>"$API_LOG"
path=$2 method=GET body='' meta='' image=''
shift 2
while [[ $# -gt 0 ]]; do
  case $1 in
    -X) method=$2 && shift 2 ;;
    --json) body=$2 && shift 2 ;;
    -F)
      case $2 in
        meta=\<*) meta=${2#meta=<} ;;
        image=@*) image=${2#image=@} && image=${image%;*} ;;
      esac
      shift 2
      ;;
    *) shift ;;
  esac
done
mkdir -p "$API_STATE"
fail() {
  echo '{"error":"unavailable","message":"the fake api is down"}'
  exit 22
}
stored() {
  jq -c --arg id "$1" '{id: $id, kind, status: "pending", note: "", sources: [.sources[] | . + {status: "current"}]}' \
    "$API_STATE/$1.meta.json"
}
case "$method $path" in
  "GET /api/homes") echo '{"items":[{"id":"home"}]}' ;;
  "GET /api/health/live") echo '{"status":"ok","commit":"c0ffee"}' ;;
  "GET /api/image-generation/limit")
    [[ ${FAKE_API:-ok} != down ]] || fail
    if [[ -f $API_STATE/limit.json ]]; then
      jq -c --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '. + {blocked: (.blockedUntil > $now)}' "$API_STATE/limit.json"
    else
      echo '{"provider":"codex","blocked":false,"blockedUntil":null,"estimated":false,"message":""}'
    fi
    ;;
  "PUT /api/image-generation/limit")
    [[ ${FAKE_API:-ok} != no-limit-write ]] || fail
    jq -c '{provider: "codex", blockedUntil, estimated, message}' <<<"$body" >"$API_STATE/limit.json"
    cat "$API_STATE/limit.json"
    ;;
  "GET /api/image-generation/attempts")
    [[ ${FAKE_API:-ok} != no-attempts ]] || fail
    jq -nc --argjson total "$(wc -l <"$API_STATE/attempts.jsonl" 2>/dev/null || echo 0)" '{items: [], total: $total}'
    ;;
  "POST /api/image-generation/attempts")
    jq -c . <<<"$body" >>"$API_STATE/attempts.jsonl"
    echo '{}'
    ;;
  "POST /api/homes/home/generated-images")
    [[ ${FAKE_API:-ok} != no-upload ]] || fail
    id=$(jq -r '.id' "$meta")
    [[ ! -f $API_STATE/$id.meta.json ]] || {
      echo '{"error":"conflict","message":"already exists"}'
      exit 22
    }
    jq -c . "$meta" >"$API_STATE/$id.meta.json"
    cp "$image" "$API_STATE/$id.image"
    [[ ${FAKE_API:-ok} != lost-answer ]] || fail
    stored "$id"
    ;;
  "GET /api/homes/home/generated-images?"*)
    find "$API_STATE" -name '*.meta.json' | sort | while read -r file; do stored "$(basename "$file" .meta.json)"; done |
      jq -sc '{items: ., total: length}'
    ;;
  "GET /api/generated-images/"*"/image" | "GET /api/generated-images/"*"/thumbnail") printf 'bytes-of-%s' "$path" ;;
  "GET /api/generated-images/"*)
    [[ -f $API_STATE/${path##*/}.meta.json ]] || {
      echo '{"error":"not_found","message":"no such image"}'
      exit 22
    }
    stored "${path##*/}"
    ;;
  *) echo "unexpected request: $method $path" >&2 && exit 1 ;;
esac
STUB
cat >"$work/uuid" <<'STUB'
#!/usr/bin/env bash
mkdir -p "$API_STATE"
n=$(($(cat "$API_STATE/uuids" 2>/dev/null || echo 0) + 1))
echo "$n" >"$API_STATE/uuids"
printf '00000000-0000-0000-0000-%012d\n' "$n"
STUB
cat >"$work/overlay-shots.sh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >>"$OVERLAY_LOG"
[[ ${FAKE_RENDER:-ok} == ok ]] || exit 1
out='' id=''
while [[ $# -gt 0 ]]; do
  case $1 in
    --out) out=$2 && shift 2 ;;
    --home | --viewport) shift 2 ;;
    *) id=$1 && shift ;;
  esac
done
mkdir -p "$out"
printf 'render' >"$out/${id:0:8}-model.png"
printf 'overlay' >"$out/${id:0:8}-overlay.png"
STUB
cat >"$work/structure-check.sh" <<'STUB'
#!/usr/bin/env bash
case ${FAKE_STRUCTURE:-kept} in
  kept) echo "structure 0.82 minimum 0.60 (0.90 of the result's edges on the photo's, chance 0.40)" ;;
  moved) echo "structure 0.10 minimum 0.60 (0.46 of the result's edges on the photo's, chance 0.40)" && exit 4 ;;
  broken) exit 1 ;;
esac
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
chmod +x "$work/photos.sh" "$work/convert" "$work/identify" "$work/codex" "$work/site-curl" \
  "$work/overlay-shots.sh" "$work/structure-check.sh" "$work/uuid"
export MY_HOME_UUID_SOURCE="$work/uuid"
export MY_HOME_PHOTOS_SH="$work/photos.sh" MY_HOME_CONVERT="$work/convert" MY_HOME_IDENTIFY="$work/identify"
export MY_HOME_CODEX="$work/codex" CODEX_HOME="$work/codex-home" TMPDIR="$work" SITE_CURL="$work/site-curl"
export MY_HOME_OVERLAY_SHOTS="$work/overlay-shots.sh" MY_HOME_STRUCTURE_CHECK="$work/structure-check.sh"
export PHOTOS_LOG="$work/photos.log" CONVERT_LOG="$work/convert.log" CODEX_LOG="$work/codex.log"
export API_LOG="$work/api.log" OVERLAY_LOG="$work/overlay.log" MY_HOME_AI_IMAGES_STATE="$work/state"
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
between() { (($1 >= $2 && $1 <= $3)); }
no_leftovers() { ! compgen -G "$work/my-home-ai-images.*" >/dev/null; }
fresh() {
  export API_STATE="$work/api-$1"
  : >"$CODEX_LOG"
  : >"$CONVERT_LOG"
  : >"$CODEX_STDIN"
  : >"$API_LOG"
  : >"$OVERLAY_LOG"
}
run() {
  code=0
  out=$("$scripts/ai-image.sh" "$@" 2>"$work/err") || code=$?
  err=$(cat "$work/err")
}
attempts() { cat "$API_STATE/attempts.jsonl" 2>/dev/null || true; }
block() { jq -c --arg until "$1" --argjson estimated "$2" -n '{provider: "codex", blockedUntil: $until, estimated: $estimated, message: "usage limit"}' >"$API_STATE/limit.json"; }
first=ai-00000000-0000-0000-0000-000000000001
second=ai-00000000-0000-0000-0000-000000000002
photo=aaaaaaaa-1111-2222-3333-444444444444
other=bbbbbbbb-1111-2222-3333-444444444444

fresh ok
run staging cleanup "$photo" --subject use:souterrain-bed --subject type:bed
check "cleanup exits 0" test "$code" -eq 0
check "cleanup prints the id of the uploaded image" test "$out" = "$first"
check "the image is uploaded as a PNG" test "$(cat "$API_STATE/$first.image")" = png
check "nothing stays on this machine" no_leftovers
check "Codex's own copy is removed" test ! -e "$CODEX_HOME/generated_images/thread-1"
meta=$(cat "$API_STATE/$first.meta.json")
check "the upload names the kind and the template" test "$(jq -r '.kind + " " + .generator + " " + .template' <<<"$meta")" = "cleanup codex cleanup@1"
check "the upload names the source photo as the base" test "$(jq -c '.sources' <<<"$meta")" = "[{\"kind\":\"photo\",\"id\":\"$photo\",\"role\":\"base\"}]"
check "the upload holds the Codex version and the structure score" test "$(jq -r '"\(.generatorVersion) \(.params.structure)"' <<<"$meta")" = "codex-cli 0.0.0-fake 0.82"
check "--subject names what the image shows" test "$(jq -c '.subjects' <<<"$meta")" = '[{"kind":"use","id":"souterrain-bed"},{"kind":"type","id":"bed"}]'
check "the upload carries only fields the api knows" test "$(jq -c 'keys' <<<"$meta")" = '["generator","generatorVersion","id","kind","model","params","prompt","sources","subjects","template"]'
log=$(cat "$CODEX_LOG")
check "Codex runs without a session file, the user's config or a writable sandbox" has "$log" "exec --ephemeral --skip-git-repo-check --ignore-user-config --sandbox read-only"
check "the source is attached as a JPEG" has "$log" "/src/$photo.jpg"
sent=$(cat "$CODEX_STDIN")
check "Codex is told to call the image tool once" has "$sent" "Call image_gen exactly once"
check "the source path is in the request" has "$sent" "/src/$photo.jpg\"]"
check "the cleanup prompt is in the request" has "$sent" "Primary request: Remove the mess from this room photo"
check "no placeholder is left in the request" lacks "$sent" "{{"
check "the attempt is recorded on staging with the image's id" test "$(attempts)" = "{\"skill\":\"cleanup\",\"outcome\":\"ok\",\"generatedImageId\":\"$first\"}"
check "it says the image is pending" has "$err" "uploaded as pending"
check "the block is read before the lock and again inside it" test "$(grep -c 'image-generation/limit$' "$API_LOG")" -eq 2
run staging status
check "status says not blocked" has "$out" "not blocked"
check "status counts the call from staging" has "$out" "Codex calls in the last 24 hours: 1 of 20"
check "status shows Codex's own limits" has "$out" "5-hour window: 10 % used"

run staging cleanup "$photo" --keep "the bedding on the bed" --supersedes "$first"
check "--keep adds a line to the prompt" has "$(cat "$CODEX_STDIN")" "Also keep unchanged: the bedding on the bed."
check "--supersedes names the image this one replaces" test "$(jq -r '.supersedesId + " " + .params.keep' "$API_STATE/$second.meta.json")" = "$first the bedding on the bed"

run staging list --kind cleanup --status pending --source "photo:$photo" --subject use:souterrain-bed
check "list prints the stored images" test "$(jq -r 'map(.id) | join(",")' <<<"$out")" = "$first,$second"
check "list encodes its filters" has "$(cat "$API_LOG")" "/api/homes/home/generated-images?limit=500&offset=0&kind=cleanup&status=pending&source=photo%3A$photo&subject=use%3Asouterrain-bed"
run staging download --dir "$work/got" "$first"
check "download saves the image and its metadata" test "$(cat "$work/got/$first.webp")$(jq -r .id "$work/got/$first.json")" = "bytes-of-/api/generated-images/$first/image$first"
check "download prints the file, the kind, the status and the sources" has "$out" "$work/got/$first.webp	cleanup	pending	from photo:$photo"
run staging download --thumbnail --dir "$work/got" "$first"
check "download --thumbnail fetches the thumbnail" has "$(cat "$work/got/$first.webp")" "/thumbnail"
run staging download --dir "$repo/tmp-ai-images" "$first"
check "a download into the repository is refused" test "$code" -eq 1
check "refused before creating anything in the repository" test ! -e "$repo/tmp-ai-images"
run staging download "$photo"
check "download takes ai- ids only" test "$code" -eq 1
run staging download ai-00000000-0000-0000-0000-000000000009
check "an unknown id fails" test "$code" -eq 1

fresh refuse
run production cleanup "$photo"
check "production is refused" test "$code" -eq 1
run production list
check "production is refused for list too" test "$code" -eq 1
run staging cleanup --dir "$work/out" "$photo"
check "--dir is refused for a generation" test "$code" -eq 1
run staging cleanup "$photo" "$other"
check "cleanup takes one photo" test "$code" -eq 1
run staging cleanup "../etc/passwd"
check "a path is not a photo id" test "$code" -eq 1
run staging cleanup "$photo" --subject bed
check "a subject without its kind is refused" test "$code" -eq 1
run staging cleanup "$photo" --supersedes "$photo"
check "--supersedes takes an ai- id" test "$code" -eq 1
run staging perspectives "$photo" --object "the person on the sofa"
check "a request about people is refused with exit 3" test "$code" -eq 3
run staging texture "$photo" --crop 600x600+900+1200 --material "the street outside"
check "a request about the location is refused with exit 3" test "$code" -eq 3
check "nothing was sent to Codex for a refused request" lacks "$(cat "$CODEX_LOG")" "exec"
check "and nothing was uploaded" lacks "$(cat "$API_LOG")" "generated-images"

fresh blocked
mkdir -p "$API_STATE"
block 2100-01-01T00:00:00.000Z false
run staging cleanup "$photo"
check "a block recorded on staging exits 75" test "$code" -eq 75
check "the block names its end" has "$err" "Codex blocked until 2100-01-01T00:00:00.000Z: no request sent"
check "no Codex process is started while blocked" test ! -s "$CODEX_LOG"
run staging status
check "status shows the block" has "$out" "blocked until 2100-01-01T00:00:00.000Z: usage limit"

fresh expired
mkdir -p "$API_STATE"
block 2001-01-01T00:00:00.000Z true
run staging geometry "$photo" --no-render
check "a block in the past no longer blocks" test "$code" -eq 0
check "geometry sends its prompt" has "$(cat "$CODEX_STDIN")" "draw the room's geometry over it"
check "--no-render sends the photo alone" test ! -s "$OVERLAY_LOG"
check "and leaves no placeholder" lacks "$(cat "$CODEX_STDIN")" "{{"
check "and names one source" test "$(jq -c '[.template, (.sources | length)]' "$API_STATE/$first.meta.json")" = '["geometry@2",1]'

fresh api-down
FAKE_API=down run staging cleanup "$photo"
check "an unreadable block exits 1" test "$code" -eq 1
check "and sends no request" test ! -s "$CODEX_LOG"
FAKE_API=no-attempts run staging cleanup "$photo"
check "an unreadable call count exits 1" test "$code" -eq 1
check "and sends no request either" test ! -s "$CODEX_LOG"

fresh cap
export MY_HOME_AI_IMAGES_DAILY_CAP=1
run staging geometry "$photo" --no-render
: >"$CODEX_LOG"
run staging geometry "$photo" --no-render
check "the daily cap exits 75" test "$code" -eq 75
check "the cap is named" has "$err" "daily cap reached (1 of 1"
check "no Codex process is started at the cap" test ! -s "$CODEX_LOG"
unset MY_HOME_AI_IMAGES_DAILY_CAP

fresh limit
FAKE_MODE=limit run staging cleanup "$photo"
check "a usage limit exits 75" test "$code" -eq 75
check "the reset time Codex gave is recorded on staging" test "$(jq -r '.blockedUntil | .[0:10]' "$API_STATE/limit.json")" = "2100-01-01"
check "a given reset time is not an estimate" test "$(jq -r '.estimated' "$API_STATE/limit.json")" = false
check "the attempt is recorded as rate_limited" has "$(attempts)" '"outcome":"rate_limited"'
: >"$CODEX_LOG"
run staging cleanup "$photo"
check "the next request exits 75 too" test "$code" -eq 75
check "and is not sent" test ! -s "$CODEX_LOG"

fresh limit-unrecorded
FAKE_API=no-limit-write FAKE_MODE=limit run staging cleanup "$photo"
check "a limit that cannot be recorded still exits 75" test "$code" -eq 75
check "and says so" has "$err" "could not be recorded"

fresh limit-no-time
before=$(date +%s)
FAKE_MODE=limit-no-time run staging cleanup "$photo"
check "a usage limit without a reset time exits 75" test "$code" -eq 75
blocked=$(date -d "$(jq -r '.blockedUntil' "$API_STATE/limit.json")" +%s)
check "it blocks for an hour" between "$blocked" $((before + 3600)) $((before + 3700))
check "and marks the time as estimated" test "$(jq -r '.estimated' "$API_STATE/limit.json")" = true

for mode in limit-code limit-rate limit-http; do
  fresh "$mode"
  FAKE_MODE=$mode run staging cleanup "$photo"
  check "a limit worded as $mode exits 75" test "$code" -eq 75
  check "$mode records a block" test "$(jq -r '.estimated' "$API_STATE/limit.json")" = true
  check "$mode records the attempt as rate_limited" has "$(attempts)" '"outcome":"rate_limited"'
  : >"$CODEX_LOG"
  run staging cleanup "$photo"
  check "after $mode the next request is not sent" test ! -s "$CODEX_LOG"
done

fresh account
FAKE_ACCOUNT=reached run staging cleanup "$photo"
check "a limit Codex's account reports exits 75" test "$code" -eq 75
check "its reset time is recorded" test "$(jq -r '.blockedUntil' "$API_STATE/limit.json")" = 2100-01-01T00:00:00Z
check "no generation is asked for" lacks "$(cat "$CODEX_LOG")" "exec"
fresh account-silent
FAKE_ACCOUNT=silent run staging cleanup "$photo"
check "unreadable account limits do not stop a request" test "$code" -eq 0

fresh codex-refused
FAKE_MODE=refused run staging cleanup "$photo"
check "a refusal by Codex exits 3" test "$code" -eq 3
check "the refusal is recorded" has "$(attempts)" '"outcome":"refused"'
FAKE_MODE=nothing run staging cleanup "$photo"
check "no image exits 1" test "$code" -eq 1
check "the failure is recorded as an error" has "$(attempts)" '"outcome":"error"'
check "nothing is uploaded for either" lacks "$(cat "$API_LOG")" "generated-images"

fresh shape
FAKE_RESULT_SIZE="1448 1086" run staging cleanup "$photo"
check "a cleanup of another shape exits 4" test "$code" -eq 4
check "the rejected image is deleted" no_leftovers
check "the rejection is recorded" has "$(attempts)" '"outcome":"rejected-by-check"'
check "a rejected image is not uploaded" lacks "$(cat "$API_LOG")" "generated-images"

fresh structure
FAKE_STRUCTURE=moved run staging cleanup "$photo"
check "a cleanup whose structure moved exits 4" test "$code" -eq 4
check "it says how far" has "$err" "the room's structure moved: structure 0.10 minimum 0.60"
check "it is deleted, not uploaded" no_leftovers
check "and recorded as rejected" has "$(attempts)" '"outcome":"rejected-by-check"'
FAKE_STRUCTURE=broken run staging cleanup "$photo"
check "a structure check that cannot run exits 1" test "$code" -eq 1
check "and uploads nothing" lacks "$(cat "$API_LOG")" "generated-images"
FAKE_STRUCTURE=moved run staging geometry "$photo" --no-render
check "the structure check is for cleanups only" test "$code" -eq 0

fresh upload-fails
FAKE_API=no-upload run staging cleanup "$photo"
check "a failed upload exits 1" test "$code" -eq 1
saved=$(grep -o "$work/my-home-ai-images\.[A-Za-z0-9]*/cleanup-[0-9TZ]*\.png" <<<"$err" | head -n1)
check "the generated image is kept and named" test -f "$saved"
check "the Codex call still counts" test "$(attempts)" = '{"skill":"cleanup","outcome":"ok"}'
: >"$CODEX_LOG"
run staging upload "$saved"
check "upload sends the kept image" test "$out" = "$first"
check "without a Codex call" test ! -s "$CODEX_LOG"
check "and removes the kept files" test -z "$(find "$(dirname "$saved")" -type f)"
run staging upload "$work/nothing.png"
check "upload needs the kept file" test "$code" -eq 1
rm -rf "$(dirname "$saved")"

fresh answer-lost
FAKE_API=lost-answer run staging cleanup "$photo"
check "an upload whose answer is lost still counts as uploaded" test "$code $out" = "0 $first"
check "and is stored once" test "$(find "$API_STATE" -name '*.meta.json' | wc -l)" -eq 1
MY_HOME_UUID_SOURCE=/proc/sys/kernel/random/uuid run staging cleanup "$photo"
check "without an override the id comes from the kernel" grep -qE '^ai-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' <<<"$out"

fresh render
run staging geometry "$photo"
check "geometry with a render exits 0" test "$code" -eq 0
check "it prints the geometry image's id, not the render's" test "$out" = "$second"
check "the model is shot from the photo's pose, in the photo's shape" has "$(cat "$OVERLAY_LOG")" "staging --out $work/my-home-ai-images-work."
check "with a viewport of the photo's aspect ratio" has "$(cat "$OVERLAY_LOG")" "--home home --viewport 1080x1440 $photo"
check "the render is stored as a model render of its own" test "$(jq -c '[.kind, .generator, .sources, .params.photoId, .params.commit, .params.viewport, .params.pose.yaw]' "$API_STATE/$first.meta.json")" = "[\"model-render\",\"my-home\",[],\"$photo\",\"c0ffee\",\"1080x1440\",0.5]"
check "the render's bytes are the model shot" test "$(cat "$API_STATE/$first.image")" = render
check "the geometry image names the photo and the render as its sources" test "$(jq -c '.sources' "$API_STATE/$second.meta.json")" = "[{\"kind\":\"photo\",\"id\":\"$photo\",\"role\":\"base\"},{\"kind\":\"generated\",\"id\":\"$first\",\"role\":\"geometry\"}]"
sent=$(cat "$CODEX_STDIN")
check "both images are sent" has "$sent" "/src/$photo.jpg\",\"$work"
check "the render is named as a reference" has "$sent" "Image 2: reference only, a render of a 3D model"
check "the photo wins over the render" has "$sent" "the photo wins"
check "no placeholder is left with a render" lacks "$sent" "{{"
check "one Codex call is recorded" test "$(attempts)" = "{\"skill\":\"geometry\",\"outcome\":\"ok\",\"generatedImageId\":\"$second\"}"
check "nothing of the render stays on this machine" no_leftovers

fresh render-fails
FAKE_RENDER=down run staging geometry "$photo"
check "a failed render exits 1" test "$code" -eq 1
check "before any request to Codex" lacks "$(cat "$CODEX_LOG")" "exec"
check "and points at --no-render" has "$err" "--no-render"

fresh render-upload-fails
FAKE_API=no-upload run staging geometry "$photo"
saved=$(grep -o "$work/my-home-ai-images\.[A-Za-z0-9]*/geometry-[0-9TZ]*\.png" <<<"$err" | head -n1)
check "a failed upload keeps the render next to the image" test -f "${saved%.png}.render.png"
run staging upload "$saved"
check "upload sends the render first, then the image" test "$out $(jq -r '.sources[1].id' "$API_STATE/$second.meta.json")" = "$second $first"
rm -rf "$(dirname "$saved")"

fresh texture
run staging cleanup "$photo" --crop 600x600+900+1200
check "a crop is refused for another kind than texture" test "$code" -eq 1
check "nothing is sent for it" test ! -s "$CODEX_LOG"
run staging texture "$photo" --material "oak planks"
check "texture needs a crop" test "$code" -eq 1
run staging texture "$photo" --crop 600x600+900+1200
check "texture needs a material" test "$code" -eq 1
run staging texture "$photo" --crop 600x600+900+1200 --material "oak planks" --metres wide
check "--metres is a number" test "$code" -eq 1
FAKE_RESULT_SIZE="1254 1254" run staging texture "$photo" --crop 600x600+900+1200 --material "oak planks" --metres 0.6
check "texture exits 0" test "$code" -eq 0
check "only the crop is sent" has "$(cat "$CONVERT_LOG")" "-crop 600x600+900+1200 +repage"
check "the material is in the prompt" has "$(cat "$CODEX_STDIN")" "the surface's material only: oak planks,"
check "the crop, the tile's size and its metres are stored" test "$(jq -c '[.kind, .params.crop, .params.tileSize, .params.metres, .sources[0].role]' "$API_STATE/$first.meta.json")" = '["texture","600x600+900+1200",1254,0.6,"reference"]'
FAKE_RESULT_SIZE="1448 1086" run staging texture "$photo" --crop 600x600+900+1200 --material "oak planks"
check "a texture that is not square exits 4" test "$code" -eq 4

fresh perspectives
run staging perspectives "$photo"
check "perspectives needs the object" test "$code" -eq 1
run staging perspectives "$photo" --object "the white cabinet" --views front,below
check "an unknown view is rejected" test "$code" -eq 1
FAKE_RESULT_SIZE="1448 1086" run staging perspectives "$photo" "$other" --object "the white cabinet, without the machine on it" --views front,right,top --subject type:cabinet
check "perspectives exits 0 with two photos" test "$code" -eq 0
sent=$(cat "$CODEX_STDIN")
check "both photos are attached" has "$sent" "/src/$other.jpg\"]"
check "the views are listed in reading order" has "$sent" "in reading order: FRONT, RIGHT, TOP."
check "the object is the subject" has "$sent" "Subject: the white cabinet, without the machine on it."
check "the kind is stored as perspective, with its views, sources and subject" test "$(jq -c '[.kind, .params.views, (.sources | map(.role)), .subjects[0].id]' "$API_STATE/$first.meta.json")" = '["perspective",["front","right","top"],["reference","reference"],"cabinet"]'
check "the attempt names the skill as the api does" has "$(attempts)" '"skill":"perspectives"'

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
