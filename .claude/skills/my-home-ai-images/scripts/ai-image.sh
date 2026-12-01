#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(cd "$script_dir/../../../.." && pwd)
prompts_dir=$script_dir/../references/prompts
codex_bin=${MY_HOME_CODEX:-codex}
photos_sh=${MY_HOME_PHOTOS_SH:-$script_dir/../../my-home-environments/scripts/photos.sh}
convert_bin=${MY_HOME_CONVERT:-convert}
identify_bin=${MY_HOME_IDENTIFY:-identify}
codex_home=${CODEX_HOME:-$HOME/.codex}
state_dir=${MY_HOME_AI_IMAGES_STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/my-home-ai-images}
daily_cap=${MY_HOME_AI_IMAGES_DAILY_CAP:-20}
call_timeout=${MY_HOME_AI_IMAGES_TIMEOUT:-420}
probe_timeout=${MY_HOME_AI_IMAGES_PROBE_TIMEOUT:-15}
lock_wait=${MY_HOME_AI_IMAGES_LOCK_WAIT:-900}
exit_blocked=75 exit_refused=3 exit_rejected=4
limit_words='usage[_ ]limit|rate[_ ]limit|too many requests'

say() { printf '%s: %s\n' "${0##*/}" "$*" >&2; }
die() {
  say "$*"
  exit 1
}
usage_text() {
  cat <<'USAGE'
ai-image.sh staging <status | cleanup | geometry | perspectives | texture> ...

Asks Codex for ONE generated image made from the owner's photos, with the prompt template of that kind
(references/prompts/), and saves it with its metadata in a directory OUTSIDE the repository.

  status                                  the recorded block, the Codex calls of the last 24 hours, Codex's limits
  cleanup <photo-id> [--keep TEXT]        the same framing without mess, people and anything legible
  geometry <photo-id>                     the same framing with planes coloured, edges drawn, objects outlined
  perspectives <photo-id>... --object TEXT [--views front,right,back,top]
                                          one sheet: the object alone, one orthographic view per panel
  texture <photo-id> --crop WxH+X+Y --material TEXT
                                          a square, tileable texture; only the crop is sent

Options of the four kinds: --dir DIR (default: a new mktemp -d), --home ID.
Prints <file>.png on stdout; <file>.json next to it holds the kind, template, prompt and source photo ids.

Exit codes: 0 an image; 75 Codex is blocked by its usage limit or the daily cap is reached (no request was
sent; carry on without the image, never wait or retry); 3 refused (by the rules or by Codex); 4 the result
failed its check and was deleted; 1 any other error; 2 usage.

One Codex call at a time on this machine (a lock). Never commit, upload or attach the files: delete the
directory when done.
USAGE
}
usage() {
  usage_text >&2
  exit 2
}

now() { date +%s; }
iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }

blocked_until() {
  [[ -f $state_dir/limit.json ]] || {
    echo 0
    return
  }
  jq -r '.blockedUntil // 0' "$state_dir/limit.json"
}
stop_if_blocked() {
  local reset
  reset=$(blocked_until)
  if ((reset > $(now))); then
    say "Codex blocked until $(iso "$reset")$(jq -r 'if .estimated then " (estimated)" else "" end' "$state_dir/limit.json"): no request sent"
    exit "$exit_blocked"
  fi
}
record_block() {
  local reset=$1 estimated=$2 message=$3
  (($(blocked_until) >= reset)) && return
  jq -n --argjson reset "$reset" --argjson estimated "$estimated" --arg message "$message" \
    --argjson at "$(now)" '{blockedUntil: $reset, estimated: $estimated, message: $message, recordedAt: $at}' \
    >"$state_dir/limit.json.new"
  mv "$state_dir/limit.json.new" "$state_dir/limit.json"
}
calls_today() {
  [[ -f $state_dir/attempts.tsv ]] || {
    echo 0
    return
  }
  awk -F'\t' -v since="$(($(now) - 86400))" '$1 >= since { n++ } END { print n + 0 }' "$state_dir/attempts.tsv"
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
  printf '%s\t%s\t%s\t%s\n' "$(now)" "$1" "$2" "$3" >>"$state_dir/attempts.tsv"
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

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -ge 2 ]] || usage
env=$1 kind=$2
shift 2
[[ $env == staging ]] || die "generated images are made on staging only (got: $env)"
for tool in jq flock timeout "$codex_bin"; do
  command -v "$tool" >/dev/null 2>&1 || die "missing dependency: $tool"
done
mkdir -p "$state_dir"

if [[ $kind == status ]]; then
  reset=$(blocked_until)
  if ((reset > $(now))); then
    printf 'blocked until %s%s: %s\n' "$(iso "$reset")" \
      "$(jq -r 'if .estimated then " (estimated)" else "" end' "$state_dir/limit.json")" \
      "$(jq -r '.message' "$state_dir/limit.json")"
  else
    echo "not blocked"
  fi
  printf 'Codex calls in the last 24 hours: %s of %s\n' "$(calls_today)" "$daily_cap"
  if limits=$(account_limits); then
    jq -r '"Codex account: " + (if .allowed then "usage allowed" else "usage limit reached" end),
      ([["5-hour window", .primary], ["week", .secondary]][] | select(.[1] != null)
        | "  \(.[0]): \(.[1].usedPercent) % used, resets \(.[1].resetsAt | todate)")' <<<"$limits"
  else
    echo "Codex account: limits not readable"
  fi
  exit 0
fi

case $kind in
  cleanup | geometry | perspectives | texture) ;;
  *) usage ;;
esac
dir='' home=() ids=() keep='' object='' views='front,right,back,top' crop='' material=''
while [[ $# -gt 0 ]]; do
  case $1 in
    --dir) dir=${2:?--dir needs a directory} && shift 2 ;;
    --home) home=(--home "${2:?--home needs an id}") && shift 2 ;;
    --keep) keep=${2:?--keep needs a text} && shift 2 ;;
    --object) object=${2:?--object needs a text} && shift 2 ;;
    --views) views=${2:?--views needs a list} && shift 2 ;;
    --crop) crop=${2:?--crop needs WxH+X+Y} && shift 2 ;;
    --material) material=${2:?--material needs a text} && shift 2 ;;
    -*) usage ;;
    *) ids+=("$1") && shift ;;
  esac
done
[[ ${#ids[@]} -gt 0 ]] || die "give a photo id"
for id in "${ids[@]}"; do
  [[ $id =~ ^[0-9a-f-]{8,64}$ ]] || die "not a photo id: $id"
done
[[ $kind == perspectives || ${#ids[@]} -eq 1 ]] || die "$kind takes one photo"
[[ ${#ids[@]} -le 4 ]] || die "at most 4 photos"
[[ -z $crop || $kind == texture ]] || die "--crop is for texture only: $kind sends the whole photo"
params='{}' role=base
prompt=$(template_body "$kind")
[[ -n $prompt ]] || die "no prompt template for $kind"
case $kind in
  cleanup)
    [[ -z $keep ]] || refuse_text --keep "$keep"
    prompt=$(fill "$prompt" keep "${keep:+Also keep unchanged: $keep.}")
    [[ -z $keep ]] || params=$(jq -n --arg keep "$keep" '{keep: $keep}')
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
    refuse_text --material "$material"
    role=reference
    prompt=$(fill "$prompt" material "$material")
    params=$(jq -n --arg crop "$crop" --arg material "$material" '{crop: $crop, material: $material}')
    ;;
esac

if [[ -n $dir ]]; then
  dir=$(realpath -m "$dir")
else
  dir=$(mktemp -d "${TMPDIR:-/tmp}/my-home-ai-images.XXXXXX")
fi
case "$dir/" in
  "$(realpath -m "$repo_root")"/*) die "refusing to write images into the repository ($dir): use a temp directory" ;;
esac
for tool in "$convert_bin" "$identify_bin"; do
  command -v "$tool" >/dev/null 2>&1 || die "missing dependency: $tool"
done

stop_if_blocked
stop_if_capped
exec 8>"$state_dir/lock"
flock -w "$lock_wait" 8 || die "another Codex image call held the lock for more than $lock_wait s"
stop_if_blocked
stop_if_capped
stop_if_account_blocked

work=$(mktemp -d "${TMPDIR:-/tmp}/my-home-ai-images-work.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$dir" "$work/src" "$work/cwd"
"$photos_sh" "$env" download "${home[@]}" --dir "$work/src" "${ids[@]}" >/dev/null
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
paths=$(printf '%s\n' "${sources[@]}" | jq -Rsc 'split("\n") | map(select(. != ""))')
request=$(fill "$(fill "$(template_body operator)" paths "$paths")" prompt "$prompt")

model_args=()
[[ -z ${MY_HOME_CODEX_MODEL-} ]] || model_args=(-m "$MY_HOME_CODEX_MODEL")
code=0
(cd "$work/cwd" && timeout "$call_timeout" "$codex_bin" exec --ephemeral --skip-git-repo-check \
  --ignore-user-config --sandbox read-only -C "$work/cwd" -c 'model_reasoning_effort="low"' \
  "${model_args[@]}" --json -o "$work/last.txt" "${image_args[@]}" - \
  <<<"$request" >"$work/events.jsonl" 2>"$work/stderr.txt") || code=$?
template=$(template_id "$kind")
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
  record_attempt "$kind" rate_limited "$template"
  stop_if_blocked
  exit "$exit_blocked"
fi
if [[ $last == REFUSED* ]]; then
  drop_codex_copy
  record_attempt "$kind" refused "$template"
  say "Codex refused: ${last#REFUSED: }"
  exit "$exit_refused"
fi
if [[ -z $made ]]; then
  record_attempt "$kind" error "$template"
  die "Codex made no image (exit $code): ${last:-$(tail -n 3 "$work/stderr.txt" | tr '\n' ' ')}"
fi

name=$kind-$(date -u +%Y%m%dT%H%M%SZ)
mv "$made" "$dir/$name.png"
drop_codex_copy
read -r width height <<<"$("$identify_bin" -format '%w %h' "$dir/$name.png")"
problem=''
case $kind in
  cleanup | geometry)
    read -r source_width source_height <<<"$("$identify_bin" -format '%w %h' "${sources[0]}")"
    if ! awk -v w="$width" -v h="$height" -v sw="$source_width" -v sh="$source_height" \
      'BEGIN { d = (w / h) / (sw / sh) - 1; exit !(d < 0.03 && d > -0.03) }'; then
      problem="the result is ${width}x${height}, another shape than the photo (${source_width}x${source_height}): the framing changed"
    fi
    ;;
  texture)
    [[ $width == "$height" ]] || problem="the texture is ${width}x${height}, not square"
    ;;
esac
if [[ -n $problem ]]; then
  rm -f "$dir/$name.png"
  record_attempt "$kind" rejected-by-check "$template"
  say "rejected: $problem"
  exit "$exit_rejected"
fi

jq -n --arg kind "${kind%s}" --arg template "$template" --arg prompt "$prompt" \
  --arg model "${MY_HOME_CODEX_MODEL:-codex default}" --arg version "$("$codex_bin" --version 2>/dev/null | head -n1)" \
  --argjson params "$params" --argjson width "$width" --argjson height "$height" \
  --arg sha256 "$(sha256sum "$dir/$name.png" | cut -d' ' -f1)" --arg at "$(iso "$(now)")" \
  --arg role "$role" \
  '{kind: $kind, generator: "codex", template: $template, model: $model, generatorVersion: $version,
    sources: [$ARGS.positional[] | {sourceKind: "photo", sourceId: ., role: $role}],
    params: $params, prompt: $prompt, width: $width, height: $height, sha256: $sha256, createdAt: $at}' \
  --args "${ids[@]}" >"$dir/$name.json"
record_attempt "$kind" ok "$template"
printf '%s\n' "$dir/$name.png"
say "not uploaded and not approved: look at it, then delete it with: rm -rf $dir"
