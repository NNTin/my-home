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
env=$1 path=$2
photo() { jq -nc --arg id "$1" --arg note "$2" '{id: $id, levelId: "souterrain", takenAt: "2026-01-02T03:04:05.000Z",
  pose: {position: {x: 1, y: -1, z: 2}, yaw: 0.5, pitch: 0}, note: $note, tags: ["wall"], requestId: null,
  subjects: (if $id == "ccc" then [{kind: "use", id: "w1", name: "Window", status: "current"}] else [] end),
  capturedRoomId: "souterrain-kitchen", capturedRoomName: "Kitchen", room: null, deletedAt: null}'; }
generated() { jq -nc --arg id "ai-$1" --arg kind "$2" --arg status "$3" --argjson sources "$4" \
  --arg supersedes "${5-}" '{id: $id, kind: $kind, status: $status, sources: ($sources | map(. + {status: "current"})),
    generator: (if $kind == "model-render" then "my-home" else "codex" end), prompt: "p", params: {n: 1}, note: "",
    tags: ["t"], template: (if $kind == "model-render" then null else "\($kind)@1" end), model: null,
    generatorVersion: null, supersedesId: (if $supersedes == "" then null else "ai-\($supersedes)" end),
    subjects: [{kind: "type", id: "bed", name: "Bed", status: "current"}], createdAt: "2026-02-0\($id[-1:])T00:00:00.000Z"}'; }
from_photo() { jq -nc --arg id "$1" '[{kind: "photo", id: $id, role: "base"}]'; }
case "$env $path" in
  *" /api/homes") echo '{"items":[{"id":"home"},{"id":"home"}]}' ;;
  "staging /api/homes/home/generated-images?"*)
    jq -nc --argjson geometry "$(generated 6 geometry approved '[{"kind":"photo","id":"ccc","role":"base"},{"kind":"generated","id":"ai-2","role":"geometry"}]')" \
      --argjson newer "$(generated 5 cleanup pending "$(from_photo aaa)" 4)" \
      --argjson rejected "$(generated 4 cleanup rejected "$(from_photo aaa)")" \
      --argjson orphan "$(generated 3 texture pending "$(from_photo zzz)")" \
      --argjson render "$(generated 2 model-render pending '[]')" \
      --argjson there "$(generated 1 cleanup approved "$(from_photo aaa)")" \
      --argjson binned "$(generated 0 cleanup approved "$(from_photo aaa)")" \
      '{items: [$geometry, $newer, $rejected, $orphan, $render, $there, $binned], total: 7}'
    ;;
  "production /api/homes/home/generated-images?"*)
    jq -nc --argjson there "$(generated 1 cleanup approved "$(from_photo aaa)")" '{items: [$there], total: 1}'
    ;;
  "production /api/homes/home/generated-images")
    for arg in "$@"; do [[ $arg != meta=\<* ]] || jq -c . "${arg#meta=<}" >>"$STUB_GENERATED"; done
    echo '{}'
    ;;
  "staging /api/homes/home/photos?"*) jq -nc --argjson a "$(photo aaa first)" --argjson b "$(photo bbb second)" \
    --argjson c "$(photo ccc third)" '{items: [$c, $b, $a], total: 3}' ;;
  "production /api/homes/home/photos?"*) jq -nc --argjson a "$(photo aaa first)" '{items: [$a], total: 1}' ;;
  "production /api/homes/home/trash")
    jq -nc --argjson b "$(photo bbb second)" --argjson binned "$(generated 0 cleanup approved "$(from_photo aaa)")" \
      '{photos: [$b], requests: [], generatedImages: [$binned]}'
    ;;
  "production /api/homes/home/photos")
    for arg in "$@"; do [[ $arg != meta=\<* ]] || cp "${arg#meta=<}" "$STUB_META"; done
    echo '{}'
    ;;
  *"/image" | *"/thumbnail") printf 'image-bytes-of-%s' "$path" ;;
  *"/api/photos/"*) photo "${path##*/}" "a note" ;;
  *"/photo-requests"*) echo '{"items":[{"id":"r1","status":"open"}],"id":"r1"}' ;;
  *) echo "unexpected request: $*" >&2 && exit 1 ;;
esac
STUB
chmod +x "$work/site-curl"
export SITE_CURL="$work/site-curl" STUB_LOG="$work/log" STUB_META="$work/meta.copy" TMPDIR="$work"
export STUB_GENERATED="$work/generated.copy"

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
not_logged() { ! logged "$1"; }
fails() { ! "$@" 2>/dev/null; }
reset() { : >"$STUB_LOG"; }

reset
out=$("$scripts/photos.sh" staging list --room souterrain-kitchen --near 4.5,-6,2 --tag wall)
check "list prints the photos" test "$(jq -r 'map(.id) | join(",")' <<<"$out")" = ccc,bbb,aaa
check "list uses the first home and encodes the filters" \
  logged "staging /api/homes/home/photos?limit=500&offset=0&roomId=souterrain-kitchen&near=4.5%2C-6%2C2&tag=wall"

reset
"$scripts/photos.sh" staging download --dir "$work/out" --level souterrain >/dev/null 2>&1
check "download saves every listed photo and its metadata" test "$(find "$work/out" -type f | wc -l)" = 6
reset
out=$("$scripts/photos.sh" staging sensors aaa)
check "sensors shows where a photo's heading came from" \
  test "$(jq -r '.heading' <<<"$out")" = "not recorded"
check "download writes the image bytes" grep -q 'image-bytes-of-/api/photos/bbb/image' "$work/out/bbb.webp"

reset
"$scripts/photos.sh" staging annotate aaa --note 'Sink on the left' --tag window >/dev/null
check "annotate patches the note and merges tags" \
  logged 'staging /api/photos/aaa -X PATCH --json {"tags":["wall","window"],"note":"Sink on the left"}'

reset
"$scripts/photos.sh" staging list --subject use:souterrain-kitchen-window >/dev/null
check "list --subject filters by subject" \
  logged "staging /api/homes/home/photos?limit=500&offset=0&subject=use%3Asouterrain-kitchen-window"
check "--subject must be type: or use:" fails "$scripts/photos.sh" staging list --subject window
check "list refuses --no-subject instead of ignoring it" \
  fails "$scripts/photos.sh" staging list --no-subject use:souterrain-kitchen-window
"$scripts/photos.sh" staging annotate ccc --subject use:w2 --subject type:window.casement --no-subject use:w1 >/dev/null
check "annotate links and unlinks subjects (the whole list is sent)" \
  logged 'staging /api/photos/ccc -X PATCH --json {"tags":["wall"],"subjects":[{"kind":"use","id":"w2"},{"kind":"type","id":"window.casement"}]}'
"$scripts/photos.sh" staging annotate ccc --subject use:w1 >/dev/null
check "annotate keeps a subject already linked once" \
  logged 'staging /api/photos/ccc -X PATCH --json {"tags":["wall"],"subjects":[{"kind":"use","id":"w1"}]}'

for command in delete purge restore; do
  check "photos.sh has no $command command" fails "$scripts/photos.sh" staging "$command" aaa
done
others=()
for f in "$scripts"/*.sh "$scripts"/*.mjs; do [[ ${f##*/} == uses.sh ]] || others+=("$f"); done
check "no script sends a DELETE" fails grep -lE -- "-X +DELETE|method: *'DELETE'" "${others[@]}"
check "no script purges or empties the trash" fails grep -lE -- '/purge|trash/empty' "$scripts"/*.sh "$scripts"/*.mjs

reset
"$scripts/photo-requests.sh" staging create --room souterrain-kitchen --at 4.5,-6 --heading-deg 90 \
  --reason 'Which wall has the window?' >/dev/null
check "create posts an agent request" logged 'staging /api/homes/home/photo-requests -X POST --json {"reason":"Which wall has the window?","requester":"agent","roomId":"souterrain-kitchen","position":{"x":4.5,"z":-6},"yaw":-1.5707963267948966}'
check "create needs a target" fails "$scripts/photo-requests.sh" staging create --reason x
check "a type subject is no target" fails "$scripts/photo-requests.sh" staging create --reason x --subject type:window.casement
reset
check "create refuses a room above the souterrain" fails "$scripts/photo-requests.sh" staging create --reason x --room ground-floor-interior
check "and sends nothing for it" not_logged "/photo-requests"
refusal_says_how() {
  local out
  out=$("$scripts/photo-requests.sh" staging create --reason x --room first-floor-interior 2>&1) && return 1
  grep -qF "garden, the patio or the street: --at X,Z without --room" <<<"$out"
}
check "the refusal says how to ask instead" refusal_says_how
"$scripts/photo-requests.sh" staging create --home home --subject use:souterrain-kitchen-window --reason test >/dev/null
check "create with only a use subject" logged 'staging /api/homes/home/photo-requests -X POST --json {"reason":"test","requester":"agent","subject":{"kind":"use","id":"souterrain-kitchen-window"}}'
"$scripts/photo-requests.sh" staging list --status all >/dev/null
check "list passes the status" logged "staging /api/homes/home/photo-requests?status=all"
"$scripts/photo-requests.sh" staging close r1 >/dev/null
check "close cancels" logged "staging /api/photo-requests/r1/cancel -X POST"
"$scripts/photo-requests.sh" staging close r1 --photo aaa >/dev/null
check "close --photo fulfils" logged 'staging /api/photo-requests/r1/fulfil -X POST --json {"photoId":"aaa"}'

reset
out=$("$scripts/photos-copy.sh" staging production --dry-run 2>"$work/err")
check "dry run lists only photos missing on the destination (not in its trash either)" \
  test "$(grep -v '^ai-' <<<"$out" | cut -f1)" = ccc
check "dry run reports the counts" grep -q '1 of 3 photo(s) to copy, 2 already there' "$work/err"
check "dry run lists the generated images to copy, a source before the image made from it" \
  test "$(grep '^ai-' <<<"$out" | cut -f1,3,4 | tr '\t\n' ' ;')" = "ai-2 model-render pending;ai-5 cleanup pending;ai-6 geometry approved;"
check "dry run counts them" grep -q '3 of 7 generated image(s) to copy, 1 skipped for a missing source' "$work/err"
check "dry run names the source that is missing on the destination" \
  grep -q 'skipped ai-3 (texture): not on the destination: photo:zzz' "$work/err"
out=$("$scripts/photos-copy.sh" staging production --dry-run --no-generated 2>"$work/err")
check "--no-generated lists photos only" test "$(cut -f1 <<<"$out")" = ccc
check "--no-generated does not ask for generated images" fails grep -q 'generated image' "$work/err"
check "dry run uploads nothing" not_logged "-X POST"
check "dry run downloads nothing" not_logged "/image"

reset
"$scripts/photos-copy.sh" staging production --since 2026-01-01T00:00:00Z >/dev/null 2>&1
check "copy passes --since to the source" \
  logged "staging /api/homes/home/photos?limit=500&offset=0&since=2026-01-01T00%3A00%3A00Z"
check "copy downloads the missing photo" logged "staging /api/photos/ccc/image"
check "copy uploads it to the destination" logged "production /api/homes/home/photos -X POST -F meta=<"
check "copy sends the photo's subjects along" grep -q '"subjects":\[{"kind":"use","id":"w1"}\]' "$work/meta.copy"
check "copy uploads exactly one photo" test "$(grep -c -- 'photos -X POST' "$STUB_LOG")" = 1
check "copy passes --since to the source's generated images too" \
  logged "staging /api/homes/home/generated-images?limit=500&offset=0&since=2026-01-01T00%3A00%3A00Z"
check "copy downloads each generated image" logged "staging /api/generated-images/ai-6/image"
check "copy uploads the generated images after the photos, sources first" \
  test "$(jq -r .id "$STUB_GENERATED" | tr '\n' ' ')" = "ai-2 ai-5 ai-6 "
check "a copied image keeps its kind, sources, template, parameters, tags and subjects" \
  test "$(sed -n 3p "$STUB_GENERATED")" = '{"id":"ai-6","kind":"geometry","generator":"codex","sources":[{"kind":"photo","id":"ccc","role":"base"},{"kind":"generated","id":"ai-2","role":"geometry"}],"prompt":"p","params":{"n":1},"note":"","tags":["t"],"template":"geometry@1","subjects":[{"kind":"type","id":"bed"}]}'
check "a model render is copied as one, without a template" \
  test "$(sed -n 1p "$STUB_GENERATED" | jq -c '[.kind, .generator, .sources, has("template")]')" = '["model-render","my-home",[],false]'
check "an image that supersedes one that is not copied is copied without that link" \
  test "$(sed -n 2p "$STUB_GENERATED" | jq -c 'has("supersedesId")')" = false
check "the status is not sent: a copy arrives as pending" fails grep -q '"status"' "$STUB_GENERATED"
check "an image that is on the destination, in its trash, rejected, or without its source is not copied" \
  fails grep -qE '"id":"ai-(0|1|3|4)"' "$STUB_GENERATED"
check "copy never writes to the source" fails grep -E '^staging .* -X ' "$STUB_LOG"
check "copy refuses to copy an environment onto itself" fails "$scripts/photos-copy.sh" staging stg --dry-run

printf '%d passed, %d failed\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
