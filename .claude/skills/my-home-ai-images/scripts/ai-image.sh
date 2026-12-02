#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../../my-home-environments/scripts/photos-lib.sh
source "$script_dir/../../my-home-environments/scripts/photos-lib.sh"
repo_root=$(cd "$script_dir/../../../.." && pwd)
prompts_dir=$script_dir/../references/prompts
codex_bin=${MY_HOME_CODEX:-codex}
photos_sh=${MY_HOME_PHOTOS_SH:-$script_dir/../../my-home-environments/scripts/photos.sh}
overlay_sh=${MY_HOME_OVERLAY_SHOTS:-$script_dir/../../my-home-photo-modelling/scripts/overlay-shots.sh}
structure_check=${MY_HOME_STRUCTURE_CHECK:-$script_dir/structure-check.sh}
convert_bin=${MY_HOME_CONVERT:-convert}
identify_bin=${MY_HOME_IDENTIFY:-identify}
uuid_source=${MY_HOME_UUID_SOURCE:-/proc/sys/kernel/random/uuid}
codex_home=${CODEX_HOME:-$HOME/.codex}
state_dir=${MY_HOME_AI_IMAGES_STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/my-home-ai-images}
daily_cap=${MY_HOME_AI_IMAGES_DAILY_CAP:-20}
call_timeout=${MY_HOME_AI_IMAGES_TIMEOUT:-420}
probe_timeout=${MY_HOME_AI_IMAGES_PROBE_TIMEOUT:-15}
lock_wait=${MY_HOME_AI_IMAGES_LOCK_WAIT:-900}
exit_blocked=75 exit_refused=3 exit_rejected=4
limit_words='usage[_ ]limit|rate[_ ]limit|too many requests'
photo_id='^[0-9a-f-]{8,64}$'
ai_id='^ai-[0-9a-f-]{36}$'

say() { printf '%s: %s\n' "${0##*/}" "$*" >&2; }
usage_text() {
  cat <<'USAGE'
ai-image.sh staging <command> ...

Asks Codex for ONE generated image made from the owner's photos, with the prompt template of that kind
(references/prompts/), uploads it to staging's image store and prints its id (ai-<uuid>) on stdout.

  status                                  the recorded block, the Codex calls of the last 24 hours, Codex's limits
  cleanup <photo-id> [--keep TEXT]        the same framing without mess, people and anything legible
  geometry <photo-id> [--no-render]       the same framing with planes coloured, edges drawn, objects outlined;
                                          a render of the model from the photo's pose is stored and sent along
  perspectives <photo-id>... --object TEXT [--views front,right,back,top]
                                          one sheet: the object alone, one orthographic view per panel
  texture <photo-id> --crop WxH+X+Y --material TEXT [--metres N]
                                          a square, tileable texture; only the crop is sent; --metres is the
                                          real width one tile covers, measured on the photo
  list [--kind K] [--status S] [--source photo:<id>|generated:<ai-id>] [--subject S] [--since TIME]
                                          the stored generated images as a JSON array, newest first
  download [--dir DIR] [--thumbnail] <ai-id>...
                                          saves <ai-id>.webp and <ai-id>.json into DIR (default: a new temp
                                          dir, never the repository)
  upload <file.png>                       uploads an image an earlier call generated but could not upload

Options of the four kinds: --subject type:<typeId>|use:<useId> (repeatable: what the image shows),
--supersedes <ai-id> (this image replaces that one), --home ID (default: the first home).

Exit codes: 0 done; 75 Codex is blocked by its usage limit or the daily cap is reached (no request was sent;
carry on without the image, never wait or retry); 3 refused (by the rules or by Codex); 4 the result failed
its check and was deleted; 1 any other error; 2 usage.

The block and the calls are kept in staging's database, for every worker. One Codex call at a time on this
machine (a lock). An uploaded image is pending until the owner approves it. Never commit or attach an image.
USAGE
}
usage() {
  usage_text >&2
  exit 2
}

now() { date +%s; }
iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }
outside_repo() {
  case "$1/" in
    "$(realpath -m "$repo_root")"/*) die "refusing to write images into the repository ($1): use a temp directory" ;;
  esac
}

stop_if_blocked() {
  local limit
  limit=$(api "$env" /api/image-generation/limit) ||
    die "cannot read Codex's block from $env: no request sent"
  [[ $(jq -r '.blocked' <<<"$limit") == true ]] || return 0
  say "Codex blocked until $(jq -r '.blockedUntil + (if .estimated then " (estimated)" else "" end)' <<<"$limit"): no request sent"
  exit "$exit_blocked"
}
record_block() {
  local body
  body=$(jq -nc --arg until "$(iso "$1")" --argjson estimated "$2" --arg message "${3:0:500}" \
    '{blockedUntil: $until, estimated: $estimated, message: $message}')
  api "$env" /api/image-generation/limit -X PUT --json "$body" >/dev/null ||
    say "the block until $(iso "$1") could not be recorded on $env: tell the orchestrator, and send no request before then"
}
calls_today() {
  local attempts
  attempts=$(api "$env" /api/image-generation/attempts) ||
    die "cannot read the Codex calls of the last 24 hours from $env: no request sent"
  jq -r '.total' <<<"$attempts"
}
stop_if_capped() {
  local calls
  calls=$(calls_today)
  if ((calls >= daily_cap)); then
    say "daily cap reached ($calls of $daily_cap Codex calls in 24 hours): no request sent"
    exit "$exit_blocked"
  fi
}
record_attempt() {
  local body
  body=$(jq -nc --arg skill "$1" --arg outcome "$2" --arg id "${3-}" \
    '{skill: $skill, outcome: $outcome} + (if $id != "" then {generatedImageId: $id} else {} end)')
  api "$env" /api/image-generation/attempts -X POST --json "$body" >/dev/null ||
    say "the call ($1, $2) could not be recorded on $env"
}

account_limits() {
  local line result='' pid out_fd in_fd
  coproc PROBE { exec timeout "$probe_timeout" "$codex_bin" app-server 2>/dev/null; }
  pid=$PROBE_PID out_fd=${PROBE[0]} in_fd=${PROBE[1]}
  printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"my-home-ai-images","version":"1"}}}' \
    '{"jsonrpc":"2.0","method":"initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read"}' 1>&"$in_fd" 2>/dev/null || true
  while IFS= read -r -t "$probe_timeout" -u "$out_fd" line 2>/dev/null; do
    if jq -e '.id == 2 and (.result | type == "object")' <<<"$line" >/dev/null 2>&1; then
      result=$line
      break
    fi
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  [[ -n $result ]] || return 1
  jq -c '.result | {allowed: (.ordinaryUsageAllowed != false and .rateLimits.rateLimitReachedType == null),
    primary: .rateLimits.primary, secondary: .rateLimits.secondary}' <<<"$result"
}
account_reset() {
  jq -r '[.primary, .secondary] | map(select(. != null and .resetsAt != null))
    | (map(select(.usedPercent >= 100)) | map(.resetsAt) | max) // (map(.resetsAt) | min) // empty' <<<"$1"
}
stop_if_account_blocked() {
  local limits reset
  limits=$(account_limits) || return 0
  [[ $(jq -r '.allowed' <<<"$limits") == false ]] || return 0
  reset=$(account_reset "$limits")
  if [[ -n $reset ]]; then
    record_block "$reset" false "Codex reports its usage limit as reached"
  else
    record_block "$(($(now) + 3600))" true "Codex reports its usage limit as reached, without a reset time"
  fi
  stop_if_blocked
  exit "$exit_blocked"
}

reset_from_message() {
  local text spec when
  text=$(grep -oiE 'try again (at|in) [^.]*' <<<"$1" | head -n1)
  case ${text,,} in
    'try again in '*) spec="now + ${text:13}" ;;
    'try again at '*) spec=$(sed -E 's/([0-9])(st|nd|rd|th)/\1/g' <<<"${text:13}") ;;
    *) return 1 ;;
  esac
  when=$(date -d "$spec" +%s 2>/dev/null) || return 1
  if ((when <= $(now))) && [[ ! $spec =~ [0-9]{4} ]]; then when=$((when + 86400)); fi
  ((when > $(now))) || return 1
  echo "$when"
}
block_after_limit() {
  local output=$1 message reset limits
  message=$(grep -oiE "[^\"]*($limit_words)[^\"]*" <<<"$output" | head -n1 | cut -c1-300) || true
  if reset=$(reset_from_message "$output"); then
    record_block "$reset" false "${message:-usage limit}"
  elif limits=$(account_limits) && reset=$(account_reset "$limits") && [[ -n $reset ]] &&
    [[ $(jq -r '.allowed' <<<"$limits") == false ]]; then
    record_block "$reset" false "${message:-usage limit}"
  else
    record_block "$(($(now) + 3600))" true "${message:-usage limit, no reset time given}"
  fi
}

refuse_text() {
  local name=$1 text=$2
  [[ ${#text} -le 300 && $text != *$'\n'* && $text != *---* && $text != *'{{'* ]] ||
    die "$name must be one line of at most 300 characters"
  if grep -qiwE 'address|street|city|town|location|located|coordinates?|gps|neighbou?rs?|neighbou?rhood|person|persons|people|faces?|child|children' <<<"$text"; then
    say "refused: $name asks about people or the location; a generated image never shows or describes either"
    exit "$exit_refused"
  fi
}
fill() {
  jq -rn --arg text "$1" --arg key "{{$2}}" --arg value "$3" '$text | split($key) | join($value)'
}
template_body() {
  awk '/^```/ { n++; next } n == 1' "$prompts_dir/$1.md"
}
template_id() {
  sed -n '1s/^# //p' "$prompts_dir/$1.md"
}

upload_file() {
  local reply id
  id=$(jq -er '.id' "$1") || return 1
  reply=$(api "$env" "/api/homes/$home_id/generated-images" -X POST -F "meta=<$1" -F "image=@$2;type=image/png") ||
    api "$env" "/api/generated-images/$id" >/dev/null 2>&1 || {
    say "the upload to $env failed: $(jq -r '.message // empty' <<<"$reply" 2>/dev/null || true)"
    return 1
  }
  printf '%s\n' "$id"
}
new_id() {
  local uuid
  if [[ -x $uuid_source ]]; then uuid=$("$uuid_source"); else uuid=$(<"$uuid_source"); fi
  [[ $uuid =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || die "no uuid from $uuid_source"
  printf 'ai-%s\n' "$uuid"
}
upload_saved() {
  local base=$1 render_id
  if [[ -f $base.render.json ]]; then
    render_id=$(upload_file "$base.render.json" "$base.render.png") || return 1
    jq -c --arg id "$render_id" '.sources += [{kind: "generated", id: $id, role: "geometry"}]' "$base.json" >"$base.json.new"
    mv "$base.json.new" "$base.json"
    rm -f "$base.render.json" "$base.render.png"
  fi
  upload_file "$base.json" "$base.png"
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -ge 2 ]] || usage
env=$1 kind=$2
shift 2
case $kind in
  status | cleanup | geometry | perspectives | texture | list | download | upload) ;;
  *) usage ;;
esac
[[ $env == staging ]] || die "generated images are made and kept on staging only (got: $env)"
require_tools curl jq

dir='' home='' ids=() keep='' object='' views='front,right,back,top' crop='' material='' metres=''
render=1 thumbnail=image supersedes='' subjects=() query=''
add_query() { query+="${query:+&}$1=$(uri "$2")"; }
while [[ $# -gt 0 ]]; do
  case $1 in
    --dir) dir=${2:?--dir needs a directory} && shift 2 ;;
    --home) home=${2:?--home needs an id} && shift 2 ;;
    --keep) keep=${2:?--keep needs a text} && shift 2 ;;
    --object) object=${2:?--object needs a text} && shift 2 ;;
    --views) views=${2:?--views needs a list} && shift 2 ;;
    --crop) crop=${2:?--crop needs WxH+X+Y} && shift 2 ;;
    --material) material=${2:?--material needs a text} && shift 2 ;;
    --metres) metres=${2:?--metres needs a number} && shift 2 ;;
    --no-render) render=0 && shift ;;
    --thumbnail) thumbnail=thumbnail && shift ;;
    --supersedes) supersedes=${2:?--supersedes needs an ai- id} && shift 2 ;;
    --subject)
      [[ ${2-} =~ ^(type|use):.+$ ]] || die "--subject takes type:<typeId> or use:<useId>, not '${2-}'"
      subjects+=("$2")
      [[ $kind != list ]] || add_query subject "$2"
      shift 2
      ;;
    --kind) add_query kind "${2:?--kind needs a kind}" && shift 2 ;;
    --status) add_query status "${2:?--status needs a status}" && shift 2 ;;
    --source) add_query source "${2:?--source needs photo:<id> or generated:<ai-id>}" && shift 2 ;;
    --since) add_query since "${2:?--since needs a time}" && shift 2 ;;
    -*) usage ;;
    *) ids+=("$1") && shift ;;
  esac
done
[[ -z $query || $kind == list ]] || die "--kind, --status, --source and --since are filters of list"
home_of() { home_id=${home:-$(default_home "$env")}; }

case $kind in
  status)
    limit=$(api "$env" /api/image-generation/limit) || die "cannot read Codex's block from $env"
    jq -r 'if .blocked then "blocked until " + .blockedUntil + (if .estimated then " (estimated)" else "" end)
      + ": " + .message else "not blocked" end' <<<"$limit"
    printf 'Codex calls in the last 24 hours: %s of %s\n' "$(calls_today)" "$daily_cap"
    if command -v "$codex_bin" >/dev/null 2>&1 && limits=$(account_limits); then
      jq -r '"Codex account: " + (if .allowed then "usage allowed" else "usage limit reached" end),
        ([["5-hour window", .primary], ["week", .secondary]][] | select(.[1] != null)
          | "  \(.[0]): \(.[1].usedPercent) % used, resets \(.[1].resetsAt | todate)")' <<<"$limits"
    else
      echo "Codex account: limits not readable"
    fi
    exit 0
    ;;
  list)
    [[ ${#ids[@]} -eq 0 ]] || usage
    home_of
    offset=0 all='[]'
    while :; do
      page=$(api "$env" "/api/homes/$home_id/generated-images?limit=500&offset=$offset${query:+&$query}") ||
        die "cannot list the generated images of $env: $(jq -r '.message // empty' <<<"$page" 2>/dev/null || true)"
      all=$(jq -c --argjson all "$all" '$all + .items' <<<"$page")
      offset=$((offset + 500))
      ((offset >= $(jq -r '.total' <<<"$page"))) && break
    done
    jq . <<<"$all"
    exit 0
    ;;
  download)
    [[ ${#ids[@]} -gt 0 ]] || die "give an ai- id"
    for id in "${ids[@]}"; do
      [[ $id =~ $ai_id ]] || die "not a generated image's id: $id"
    done
    if [[ -n $dir ]]; then
      dir=$(realpath -m "$dir")
      outside_repo "$dir"
    else
      dir=$(mktemp -d "${TMPDIR:-/tmp}/my-home-ai-images.XXXXXX")
    fi
    mkdir -p "$dir"
    for id in "${ids[@]}"; do
      api "$env" "/api/generated-images/$id" >"$dir/$id.json" || {
        rm -f "$dir/$id.json"
        rmdir "$dir" 2>/dev/null || true
        die "no generated image $id on $env"
      }
      api "$env" "/api/generated-images/$id/$thumbnail" >"$dir/$id.webp"
      jq -r --arg file "$dir/$id.webp" '"\($file)\t\(.kind)\t\(.status)\tfrom \(
        .sources | map("\(.kind):\(.id)" + (if .status != "current" then " (\(.status))" else "" end))
        | if length == 0 then "the model" else join(", ") end)\t\(.note)"' "$dir/$id.json"
    done
    printf '%d image(s) in %s (rm -rf it when done)\n' "${#ids[@]}" "$dir" >&2
    exit 0
    ;;
  upload)
    [[ ${#ids[@]} -eq 1 && ${ids[0]} == *.png && -f ${ids[0]} && -f ${ids[0]%.png}.json ]] ||
      die "upload takes the <file>.png a failed upload named, with its <file>.json next to it"
    home_of
    id=$(upload_saved "${ids[0]%.png}") || exit 1
    rm -f "${ids[0]}" "${ids[0]%.png}.json"
    printf '%s\n' "$id"
    say "uploaded as pending: the owner approves it in the app"
    exit 0
    ;;
esac

require_tools flock timeout "$codex_bin" "$convert_bin" "$identify_bin"
[[ ${#ids[@]} -gt 0 ]] || die "give a photo id"
for id in "${ids[@]}"; do
  [[ $id =~ $photo_id ]] || die "not a photo id: $id"
done
[[ $kind == perspectives || ${#ids[@]} -eq 1 ]] || die "$kind takes one photo"
[[ ${#ids[@]} -le 4 ]] || die "at most 4 photos"
[[ -z $crop || $kind == texture ]] || die "--crop is for texture only: $kind sends the whole photo"
[[ -z $metres || $kind == texture ]] || die "--metres is for texture only"
[[ -z $supersedes || $supersedes =~ $ai_id ]] || die "--supersedes takes an ai- id, not '$supersedes'"
[[ -z $dir ]] || die "--dir is for download: a generated image is uploaded, not kept"
params='{}' role=base
prompt=$(template_body "$kind")
[[ -n $prompt ]] || die "no prompt template for $kind"
case $kind in
  cleanup)
    [[ -z $keep ]] || refuse_text --keep "$keep"
    prompt=$(fill "$prompt" keep "${keep:+Also keep unchanged: $keep.}")
    [[ -z $keep ]] || params=$(jq -n --arg keep "$keep" '{keep: $keep}')
    ;;
  geometry)
    if [[ $render == 1 ]]; then
      prompt=$(fill "$prompt" render_input '; Image 2: reference only, a render of a 3D model of the same room from the same camera')
      prompt=$(fill "$prompt" render_rule ' Image 2 only tells which surfaces, openings and pieces of furniture to expect: where it and the photo disagree, the photo wins. Never copy the position of a line from Image 2 and never draw anything of Image 2 into the result.')
    else
      prompt=$(fill "$(fill "$prompt" render_input '')" render_rule '')
    fi
    ;;
  perspectives)
    [[ -n $object ]] || die "perspectives needs --object TEXT: which object, and what stands on it that is not part of it"
    refuse_text --object "$object"
    [[ $views =~ ^(front|right|left|back|top)(,(front|right|left|back|top)){0,3}$ ]] ||
      die "--views is up to four of front,right,left,back,top"
    role=reference
    view_list=${views//,/, }
    view_list=${view_list^^}
    prompt=$(fill "$(fill "$prompt" object "$object")" views "$view_list")
    params=$(jq -n --arg object "$object" --arg views "$views" '{object: $object, views: ($views | split(","))}')
    ;;
  texture)
    [[ $crop =~ ^[1-9][0-9]*x[1-9][0-9]*\+[0-9]+\+[0-9]+$ ]] || die "texture needs --crop WxH+X+Y in the photo's pixels"
    [[ -n $material ]] || die "texture needs --material TEXT: what the surface is made of"
    [[ -z $metres || $metres =~ ^[0-9]+(\.[0-9]+)?$ ]] || die "--metres is a number of metres, like 0.6"
    refuse_text --material "$material"
    role=reference
    prompt=$(fill "$prompt" material "$material")
    params=$(jq -n --arg crop "$crop" --arg material "$material" --arg metres "$metres" \
      '{crop: $crop, material: $material} + (if $metres != "" then {metres: ($metres | tonumber)} else {} end)')
    ;;
esac

mkdir -p "$state_dir"
stop_if_blocked
stop_if_capped
exec 8>"$state_dir/lock"
flock -w "$lock_wait" 8 || die "another Codex image call held the lock for more than $lock_wait s"
stop_if_blocked
stop_if_capped
stop_if_account_blocked
home_of

work=$(mktemp -d "${TMPDIR:-/tmp}/my-home-ai-images-work.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/src" "$work/cwd"
"$photos_sh" "$env" download --dir "$work/src" "${ids[@]}" >/dev/null 2>"$work/download.txt" ||
  die "the photos could not be downloaded: $(tail -n 2 "$work/download.txt" | tr '\n' ' ')"
sources=() image_args=()
for id in "${ids[@]}"; do
  [[ -f $work/src/$id.webp ]] || die "photo $id was not downloaded"
  if [[ -n $crop ]]; then
    "$convert_bin" "$work/src/$id.webp" -crop "$crop" +repage -quality 95 "$work/src/$id.jpg"
  else
    "$convert_bin" "$work/src/$id.webp" -quality 92 "$work/src/$id.jpg"
  fi
  sources+=("$work/src/$id.jpg")
  image_args+=(-i "$work/src/$id.jpg")
done

render_meta=''
if [[ $kind == geometry && $render == 1 ]]; then
  id=${ids[0]}
  viewport=$(jq -r '.image | if .width >= .height then "\((1080 * .width / .height) | round)x1080"
    else "1080x\((1080 * .height / .width) | round)" end' "$work/src/$id.json") ||
    die "photo $id has no size: no request sent to Codex"
  "$overlay_sh" "$env" --out "$work/render" --home "$home_id" --viewport "$viewport" "$id" >&2 ||
    die "the render of the model from photo $id failed: no request sent to Codex (geometry --no-render sends the photo alone)"
  [[ -f $work/render/${id:0:8}-model.png ]] ||
    die "the render of the model from photo $id is missing: no request sent to Codex"
  deployed=$(api "$env" /api/health/live | jq -r '.commit // empty') || deployed=''
  render_meta=$(jq -c --arg id "$id" --arg viewport "$viewport" --arg commit "$deployed" --arg own "$(new_id)" \
    '{id: $own, kind: "model-render", generator: "my-home", sources: [],
      params: {photoId: $id, pose: .pose, viewport: $viewport, commit: $commit}}' "$work/src/$id.json")
  "$convert_bin" "$work/render/${id:0:8}-model.png" -quality 92 "$work/src/render.jpg"
  sources+=("$work/src/render.jpg")
  image_args+=(-i "$work/src/render.jpg")
fi
paths=$(printf '%s\n' "${sources[@]}" | jq -Rsc 'split("\n") | map(select(. != ""))')
request=$(fill "$(fill "$(template_body operator)" paths "$paths")" prompt "$prompt")

model_args=()
[[ -z ${MY_HOME_CODEX_MODEL-} ]] || model_args=(-m "$MY_HOME_CODEX_MODEL")
code=0
(cd "$work/cwd" && timeout "$call_timeout" "$codex_bin" exec --ephemeral --skip-git-repo-check \
  --ignore-user-config --sandbox read-only -C "$work/cwd" -c 'model_reasoning_effort="low"' \
  "${model_args[@]}" --json -o "$work/last.txt" "${image_args[@]}" - \
  <<<"$request" >"$work/events.jsonl" 2>"$work/stderr.txt") || code=$?
output=$(cat "$work/events.jsonl" "$work/stderr.txt" "$work/last.txt" 2>/dev/null || true)
last=$(cat "$work/last.txt" 2>/dev/null || true)
thread=$(jq -r 'select(.type == "thread.started") | .thread_id' "$work/events.jsonl" 2>/dev/null | head -n1)
made=''
if [[ $thread =~ ^[0-9a-zA-Z-]+$ && -d $codex_home/generated_images/$thread ]]; then
  made=$(find "$codex_home/generated_images/$thread" -maxdepth 1 -type f -name '*.png' | sort | head -n1)
fi
drop_codex_copy() {
  [[ -z $made ]] || rm -rf "${codex_home:?}/generated_images/$thread"
}

if [[ -z $made ]] && grep -qiE "$limit_words" <<<"$output"; then
  block_after_limit "$output"
  record_attempt "$kind" rate_limited
  stop_if_blocked
  exit "$exit_blocked"
fi
if [[ $last == REFUSED* ]]; then
  drop_codex_copy
  record_attempt "$kind" refused
  say "Codex refused: ${last#REFUSED: }"
  exit "$exit_refused"
fi
if [[ -z $made ]]; then
  record_attempt "$kind" error
  die "Codex made no image (exit $code): ${last:-$(tail -n 3 "$work/stderr.txt" | tr '\n' ' ')}"
fi

kept=$(mktemp -d "${TMPDIR:-/tmp}/my-home-ai-images.XXXXXX")
base=$kept/$kind-$(date -u +%Y%m%dT%H%M%SZ)
mv "$made" "$base.png"
drop_codex_copy
read -r width height <<<"$("$identify_bin" -format '%w %h' "$base.png")"
problem=''
case $kind in
  cleanup | geometry)
    read -r source_width source_height <<<"$("$identify_bin" -format '%w %h' "${sources[0]}")"
    if ! awk -v w="$width" -v h="$height" -v sw="$source_width" -v sh="$source_height" \
      'BEGIN { d = (w / h) / (sw / sh) - 1; exit !(d < 0.03 && d > -0.03) }'; then
      problem="the result is ${width}x${height}, another shape than the photo (${source_width}x${source_height}): the framing changed"
    elif [[ $kind == cleanup ]]; then
      checked=0
      structure=$("$structure_check" "${sources[0]}" "$base.png") || checked=$?
      case $checked in
        0) params=$(jq -c --arg score "$(awk '{ print $2 }' <<<"$structure")" '. + {structure: ($score | tonumber)}' <<<"$params") ;;
        "$exit_rejected") problem="the room's structure moved: $structure" ;;
        *)
          record_attempt "$kind" error
          rm -rf "$kept"
          die "the structure check failed to run: the image was deleted"
          ;;
      esac
    fi
    ;;
  texture)
    [[ $width == "$height" ]] || problem="the texture is ${width}x${height}, not square"
    [[ -n $problem ]] || params=$(jq -c --argjson size "$width" '. + {tileSize: $size}' <<<"$params")
    ;;
esac
if [[ -n $problem ]]; then
  rm -rf "$kept"
  record_attempt "$kind" rejected-by-check
  say "rejected: $problem"
  exit "$exit_rejected"
fi

as_subjects() { jq -nc '$ARGS.positional | map(capture("^(?<kind>[a-z]+):(?<id>.+)$"))' --args "$@"; }
jq -n --arg kind "${kind%s}" --arg template "$(template_id "$kind")" --arg prompt "$prompt" \
  --arg model "${MY_HOME_CODEX_MODEL:-codex default}" --arg version "$("$codex_bin" --version 2>/dev/null | head -n1)" \
  --argjson params "$params" --arg role "$role" --arg supersedes "$supersedes" \
  --argjson subjects "$(as_subjects "${subjects[@]}")" --arg id "$(new_id)" \
  '{id: $id, kind: $kind, generator: "codex", template: $template, model: $model, generatorVersion: $version,
    sources: [$ARGS.positional[] | {kind: "photo", id: ., role: $role}], params: $params, prompt: $prompt}
    + (if $supersedes != "" then {supersedesId: $supersedes} else {} end)
    + (if ($subjects | length) > 0 then {subjects: $subjects} else {} end)' \
  --args "${ids[@]}" >"$base.json"
if [[ -n $render_meta ]]; then
  printf '%s\n' "$render_meta" >"$base.render.json"
  mv "$work/render/${ids[0]:0:8}-model.png" "$base.render.png"
fi

if ! id=$(upload_saved "$base"); then
  record_attempt "$kind" ok
  die "the image was generated but not uploaded. It is kept in $kept: when $env answers again, run '${0##*/} $env upload $base.png' (no new Codex call), or delete the directory"
fi
rm -rf "$kept"
record_attempt "$kind" ok "$id"
printf '%s\n' "$id"
say "uploaded as pending: look at it with '${0##*/} $env download $id'; the owner approves it in the app"
