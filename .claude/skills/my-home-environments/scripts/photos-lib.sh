# shellcheck shell=bash
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

SITE_CURL=${SITE_CURL:-$(dirname "${BASH_SOURCE[0]}")/site-curl.sh}

api() {
  "$SITE_CURL" "$@"
}

uri() {
  jq -rn --arg v "$1" '$v | @uri'
}

default_home() {
  local id
  id=$(api "$1" /api/homes | jq -er '.items[0].id') || die "no home found on $1"
  printf '%s\n' "$id"
}

list_photos() {
  local env=$1 home=$2 query=${3:-} offset=0 page total all='[]'
  while :; do
    page=$(api "$env" "/api/homes/$home/photos?limit=500&offset=$offset${query:+&$query}") || return
    all=$(jq -c --argjson all "$all" '$all + .items' <<<"$page")
    total=$(jq -r '.total' <<<"$page")
    offset=$((offset + 500))
    ((offset >= total)) && break
  done
  printf '%s\n' "$all"
}

list_generated() {
  local env=$1 home=$2 query=${3:-} offset=0 page total all='[]'
  while :; do
    page=$(api "$env" "/api/homes/$home/generated-images?limit=500&offset=$offset${query:+&$query}") || return
    all=$(jq -c --argjson all "$all" '$all + .items' <<<"$page")
    total=$(jq -r '.total' <<<"$page")
    offset=$((offset + 500))
    ((offset >= total)) && break
  done
  printf '%s\n' "$all"
}
