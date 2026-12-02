#!/usr/bin/env bash
set -euo pipefail
[ $# -eq 2 ] || { echo 'usage: distribution-smoke.sh <image> <environment>' >&2; exit 2; }
image=$1 environment=$2
cd "$(dirname "$0")/../.."
fail() { echo "FAIL $*" >&2; exit 1; }
container=$(docker run -d --read-only --tmpfs /tmp -p 127.0.0.1:18080:8080 "$image")
trap 'docker rm -f "$container" > /dev/null' EXIT
for _ in $(seq 1 30); do
  curl -fsS -o /dev/null http://127.0.0.1:18080/healthz && break
  sleep 1
done
work=$(mktemp -d)
status=$(curl -sS -o "$work/served.json" -D "$work/headers" -w '%{http_code}' http://127.0.0.1:18080/.well-known/assetlinks.json)
[ "$status" = 200 ] || fail "the statements answer $status"
grep -qi '^content-type: application/json' "$work/headers" || fail 'the statements are not served as JSON'
node tools/android/cli.mjs statements "$environment" > "$work/expected.json"
cmp "$work/served.json" "$work/expected.json" || fail "the image does not serve $environment's statements"
for path in / /index.html /downloads/android/latest.apk /.well-known/ /.well-known/other.json; do
  status=$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:18080$path")
  [ "$status" = 404 ] || fail "$path answers $status, not 404"
done
status=$(curl -sS -o /dev/null -w '%{http_code}' -L --max-redirs 0 http://127.0.0.1:18080/.well-known/assetlinks.json)
[ "$status" = 200 ] || fail 'the statements redirect'
echo "PASS distribution image for $environment"
