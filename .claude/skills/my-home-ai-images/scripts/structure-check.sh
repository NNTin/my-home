#!/usr/bin/env bash
set -euo pipefail
convert_bin=${MY_HOME_CONVERT:-convert}
identify_bin=${MY_HOME_IDENTIFY:-identify}
minimum=${MY_HOME_AI_IMAGES_STRUCTURE_MIN:-0.6}
long_side=384 reach=5 exit_rejected=4

die() {
  printf '%s: %s\n' "${0##*/}" "$*" >&2
  exit 1
}
usage_text() {
  cat <<'USAGE'
structure-check.sh <source-image> <result-image>

Did a cleanup keep the room where it is? Compares the edge maps of a photo and of the image generated from it,
both scaled to the same small size: the share of the result's edges that lie on or next to an edge of the
photo, above what chance alone would give. Removing things lowers nothing; drawing walls, openings or furniture
where the photo has none does.

Prints one line: structure <score> minimum <minimum> (<share> of the result's edges on the photo's, chance <share>).
Exit codes: 0 the structure is kept; 4 it moved, or the result has no edges at all; 1 an error; 2 usage.
MY_HOME_AI_IMAGES_STRUCTURE_MIN sets the minimum (default 0.6).
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -eq 2 ]] || {
  usage_text >&2
  exit 2
}
source_image=$1 result_image=$2
for tool in "$convert_bin" "$identify_bin" awk; do
  command -v "$tool" >/dev/null 2>&1 || die "missing dependency: $tool"
done
[[ -f $source_image && -f $result_image ]] || die "both images must exist"

work=$(mktemp -d "${TMPDIR:-/tmp}/my-home-structure.XXXXXX")
trap 'rm -rf "$work"' EXIT
read -r width height <<<"$("$identify_bin" -format '%w %h' "$result_image")"
[[ $width =~ ^[1-9][0-9]*$ && $height =~ ^[1-9][0-9]*$ ]] || die "cannot read the size of $result_image"
size=$(awk -v w="$width" -v h="$height" -v l="$long_side" \
  'BEGIN { s = l / (w > h ? w : h); printf "%dx%d", (w * s < 1 ? 1 : w * s), (h * s < 1 ? 1 : h * s) }')

edges() {
  "$convert_bin" "$1" -auto-orient -colorspace Gray -resize "$size!" -blur 0x1.2 -canny '0x1+10%+30%' "$2"
}
mean() {
  "$convert_bin" "$@" -format '%[fx:mean]' info:
}
edges "$source_image" "$work/source.png"
edges "$result_image" "$work/result.png"
"$convert_bin" "$work/source.png" -morphology Dilate "Disk:$reach" "$work/near.png"
chance=$(mean "$work/near.png")
drawn=$(mean "$work/result.png")
kept=$(mean "$work/result.png" "$work/near.png" -compose Multiply -composite)

awk -v chance="$chance" -v drawn="$drawn" -v kept="$kept" -v minimum="$minimum" -v rejected="$exit_rejected" '
  BEGIN {
    if (drawn < 0.002) {
      printf "structure 0.00 minimum %.2f (the result has no edges)\n", minimum
      exit rejected
    }
    share = kept / drawn
    score = chance >= 0.999 ? 0 : (share - chance) / (1 - chance)
    printf "structure %.2f minimum %.2f (%.2f of the result'"'"'s edges on the photo'"'"'s, chance %.2f)\n", score, minimum, share, chance
    exit score >= minimum ? 0 : rejected
  }'
