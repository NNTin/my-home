#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=photos-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/photos-lib.sh"

usage_text() {
  cat <<'USAGE'
photos-copy.sh <from-env> <to-env> [--home ID] [--to-home ID] [--since TIME] [--no-generated] [--dry-run]

Copies photos, and the images generated from them, from one environment's photo store to the other's, e.g.
what the owner took and approved on staging to production: photos-copy.sh staging production --dry-run.
Never automatic; run it when the owner asks.

- A photo keeps its id, pose, time, captured room, note, tags and request id. The destination re-encodes the
  image like every upload, so a copy costs one more lossy generation. Photos whose id already exists on the
  destination (also in its trash) are skipped, so the copy can be repeated.
- Only adds photos: nothing is changed or deleted on either side. Photos in the source's trash are not copied.
- A generated image (docs/photos.md, Generated images) keeps its id, kind, sources, prompt, template, model,
  parameters, note, tags and subjects. It is copied after the photos, a source before the image made from it
  (a model render before its geometry image), and only when every source is on the destination, also in its
  trash, or copied in the same run; the others are listed as skipped with the missing source. A rejected image
  is not copied. A copy arrives as pending: approving is the owner's on every environment. The usage-limit
  block and the recorded calls are never copied. --no-generated copies photos only.
- --since TIME copies photos taken, and images generated, at or after that time (ISO 8601). --home defaults to
  the source's first home; --to-home defaults to the same id.
- --dry-run lists what would be copied and changes nothing.
USAGE
}

usage() {
  usage_text >&2
  exit 2
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

[[ $# -ge 2 ]] || usage
from=$1 to=$2
shift 2
resolve_env "$to" && to_host=$SITE_HOST
resolve_env "$from" && from_host=$SITE_HOST
[[ $from_host != "$to_host" ]] || die "source and destination are the same environment"
require_tools curl jq

home='' to_home='' query='' dry_run=0 with_generated=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --home) home=${2:?} && shift 2 ;;
    --to-home) to_home=${2:?} && shift 2 ;;
    --since) query="since=$(uri "${2:?}")" && shift 2 ;;
    --no-generated) with_generated=0 && shift ;;
    --dry-run) dry_run=1 && shift ;;
    *) usage ;;
  esac
done
home=${home:-$(default_home "$from")}
to_home=${to_home:-$home}

source_photos=$(list_photos "$from" "$home" "$query")
existing=$(list_photos "$to" "$to_home" | jq -c 'map(.id)')
trash=$(api "$to" "/api/homes/$to_home/trash")
trashed=$(jq -c '.photos | map(.id)' <<<"$trash")
pending=$(jq -c --argjson existing "$existing" --argjson trashed "$trashed" \
  'map(select(.id as $id | ($existing + $trashed) | index($id) | not)) | reverse' <<<"$source_photos")

total=$(jq length <<<"$source_photos")
count=$(jq length <<<"$pending")
printf '%s (%s) -> %s (%s): %d of %d photo(s) to copy, %d already there\n' \
  "$from" "$home" "$to" "$to_home" "$count" "$total" "$((total - count))" >&2
jq -r '.[] | "\(.id)\t\(.takenAt)\t\(.capturedRoomName // "no room")\t\(.note)"' <<<"$pending"

images='[]' images_there='[]'
if [[ $with_generated == 1 ]]; then
  source_images=$(list_generated "$from" "$home" "$query")
  images_there=$(jq -c --argjson existing "$(list_generated "$to" "$to_home" | jq -c 'map(.id)')" \
    '$existing + ((.generatedImages // []) | map(.id))' <<<"$trash")
  photos_there=$(jq -c --argjson existing "$existing" --argjson trashed "$trashed" \
    '$existing + $trashed + map(.id)' <<<"$pending")
  plan=$(jq -c --argjson images "$images_there" --argjson photos "$photos_there" '
    def missing($photos; $have): [.sources[]
      | select((.kind == "photo" and (.id | IN($photos[]) | not))
          or (.kind == "generated" and (.id | IN($have[]) | not)))
      | "\(.kind):\(.id)"];
    (map(select(.status != "rejected" and (.id | IN($images[]) | not))) | reverse) as $wanted
    | {copy: [], have: $images, left: $wanted}
    | until(. as $s | ($s.left | map(select(missing($photos; $s.have) == [])) | length) == 0;
        . as $s | ($s.left | map(select(missing($photos; $s.have) == []))) as $ready
        | {copy: ($s.copy + $ready), have: ($s.have + ($ready | map(.id))), left: ($s.left - $ready)})
    | . as $s | {copy, skipped: [.left[] | {id, kind, missing: missing($photos; $s.have)}]}
  ' <<<"$source_images")
  images=$(jq -c '.copy' <<<"$plan")
  skipped=$(jq -c '.skipped' <<<"$plan")
  printf '%d of %d generated image(s) to copy, %d skipped for a missing source\n' \
    "$(jq length <<<"$images")" "$(jq length <<<"$source_images")" "$(jq length <<<"$skipped")" >&2
  jq -r '.[] | "\(.id)\t\(.createdAt)\t\(.kind)\t\(.status)"' <<<"$images"
  jq -r '.[] | "skipped \(.id) (\(.kind)): not on the destination: \(.missing | join(", "))"' <<<"$skipped" >&2
fi
if [[ $dry_run == 1 ]]; then
  echo "dry run: nothing copied" >&2
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
copied=0
while IFS= read -r photo; do
  id=$(jq -r .id <<<"$photo")
  api "$from" "/api/photos/$id/image" >"$work/image.webp"
  jq -c '{id, levelId, pose, takenAt, note, tags, requestId, capturedRoomId, capturedRoomName}
    + (if .sensors then {sensors} else {} end)
    + (if (.subjects // []) != [] then {subjects: (.subjects | map({kind, id}))} else {} end)' \
    <<<"$photo" >"$work/meta.json"
  api "$to" "/api/homes/$to_home/photos" -X POST -F "meta=<$work/meta.json" \
    -F "image=@$work/image.webp;type=image/webp" >/dev/null ||
    die "copying photo $id failed after $copied photo(s); fix the error and run the copy again"
  copied=$((copied + 1))
done < <(jq -c '.[]' <<<"$pending")
printf 'copied %d photo(s) to %s\n' "$copied" "$to" >&2

copied=0
while IFS= read -r image; do
  id=$(jq -r .id <<<"$image")
  api "$from" "/api/generated-images/$id/image" >"$work/image.webp"
  jq -c --argjson there "$(jq -c --argjson there "$images_there" '$there + map(.id)' <<<"$images")" '
    {id, kind, generator, sources: (.sources | map({kind, id, role})), prompt, params, note, tags}
    + (if .template then {template} else {} end)
    + (if .model then {model} else {} end)
    + (if .generatorVersion then {generatorVersion} else {} end)
    + (if .supersedesId and (.supersedesId | IN($there[])) then {supersedesId} else {} end)
    + (if (.subjects // []) != [] then {subjects: (.subjects | map({kind, id}))} else {} end)' \
    <<<"$image" >"$work/meta.json"
  api "$to" "/api/homes/$to_home/generated-images" -X POST -F "meta=<$work/meta.json" \
    -F "image=@$work/image.webp;type=image/webp" >/dev/null ||
    die "copying generated image $id failed after $copied image(s); fix the error and run the copy again"
  copied=$((copied + 1))
done < <(jq -c '.[]' <<<"$images")
[[ $with_generated == 0 ]] || printf 'copied %d generated image(s) to %s\n' "$copied" "$to" >&2
