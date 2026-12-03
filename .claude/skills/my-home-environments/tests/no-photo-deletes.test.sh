#!/usr/bin/env bash
# shellcheck disable=SC2016,SC2317,SC2329 # the fixtures are literal lines, and the helpers run through check()
set -euo pipefail
skills=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

delete='-X *DELETE|-XDELETE|--request *DELETE|method: *.DELETE.|request\.delete\(|[(,] *['"'"'"]DELETE['"'"'"]'
allowed='/(placements|notes)/|REMOVABLE\.test'

findings() {
  grep -nE -- '/purge|trash/empty' "$@" || true
  grep -nE -- "$delete" "$@" | grep -vE -- "$allowed" || true
}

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
found() { [[ -n $(findings "$@") ]]; }
clean() { [[ -z $(findings "$@") ]]; }

cat >"$work/first-compass-smoke.mjs" <<'JS'
      await api(`/api/photos/${photoId}`, { method: 'DELETE' });
      await api(`/api/photos/${photoId}/purge`, { method: 'POST' });
JS
check "the first compass smoke's delete and purge of a photo are found" \
  test "$(findings "$work/first-compass-smoke.mjs" | wc -l)" -eq 2

for line in \
  'curl -X DELETE "$base/photos/$id"' \
  'curl -XDELETE "$base/photo-requests/$id"' \
  'curl --request DELETE "$base/photos/$id"' \
  'fetch(url, { method: "DELETE" })' \
  'await page.request.delete(`/api/photos/${id}`)' \
  "await api.send('DELETE', \`/api/photos/\${id}\`)" \
  'api "/api/homes/home/trash/empty" -X POST'; do
  printf '%s\n' "$line" >"$work/one.sh"
  check "found: $line" found "$work/one.sh"
done

for line in \
  'uapi "$(base)/placements/${args[0]}?version=$version" -X DELETE' \
  'uapi "/api/notes/${args[0]}" -X DELETE' \
  'const removed = method === '"'"'DELETE'"'"';' \
  '--request) add_query requestId "${2:?}" && shift 2 ;;'; do
  printf '%s\n' "$line" >"$work/one.sh"
  check "not found: $line" clean "$work/one.sh"
done

mapfile -t scripts < <(find "$skills"/*/scripts "$skills"/*/src -type f ! -name "*.test.ts" 2>/dev/null)
out=$(findings "${scripts[@]}")
[[ -z $out ]] || printf '%s\n' "$out" | sed 's/^/      /'
check "no skill script deletes or purges a photo or a photo request, or empties the trash" test -z "$out"

printf '%s passed, %s failed\n' "$pass" "$fail"
[[ $fail -eq 0 ]]
