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
for path in / /index.html /.well-known/ /.well-known/other.json; do
  status=$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:18080$path")
  [ "$status" = 404 ] || fail "$path answers $status, not 404"
done
status=$(curl -sS -o /dev/null -w '%{http_code}' -L --max-redirs 0 http://127.0.0.1:18080/.well-known/assetlinks.json)
[ "$status" = 200 ] || fail 'the statements redirect'
set_dir=apps/android/distribution/release-set/downloads/android
base=http://127.0.0.1:18080/downloads/android
curl -fsS -D "$work/headers" -o "$work/release.json" "$base/release.json"
grep -qi '^content-type: application/json' "$work/headers" || fail 'release.json is not served as JSON'
grep -qi '^cache-control: no-store'$'\r''$' "$work/headers" || fail 'release.json may be kept by a cache'
cmp "$work/release.json" "$set_dir/release.json" || fail 'the image does not serve its release.json'
apk=$(jq -r .apk.path "$work/release.json")
[ "$(jq -r .environment "$work/release.json")" = "$environment" ] || fail "the release is not $environment's"
curl -sS -o /dev/null -D "$work/headers" "$base/latest.apk"
grep -q '^HTTP/1.1 302' "$work/headers" || fail 'latest.apk does not redirect'
grep -qi '^cache-control: no-store'$'\r''$' "$work/headers" || fail 'the redirect of latest.apk may be kept by a cache, and would then name an older file'
grep -qi "^location: /downloads/android/$apk"$'\r''$' "$work/headers" || fail "latest.apk does not redirect to $apk on the same origin"
curl -fsS -D "$work/headers" -o "$work/served.apk" "$base/$apk"
grep -qi '^content-type: application/vnd.android.package-archive' "$work/headers" || fail 'the APK has another content type'
grep -qi '^content-disposition: attachment' "$work/headers" || fail 'the APK is not an attachment'
grep -qi '^cache-control: .*immutable' "$work/headers" || fail 'a versioned APK is not immutable'
[ "$(sha256sum "$work/served.apk" | cut -d' ' -f1)" = "$(jq -r .apkSha256 "$work/release.json")" ] || fail 'the APK is not the file its release names'
[ "$(stat -c %s "$work/served.apk")" = "$(jq -r .apk.size "$work/release.json")" ] || fail 'the APK has another size than its release names'
status=$(curl -sS -o "$work/part" -w '%{http_code}' -H 'Range: bytes=0-99' "$base/$apk")
[ "$status" = 206 ] && [ "$(stat -c %s "$work/part")" = 100 ] || fail 'the APK cannot be fetched in ranges'
for kept in $(jq -r '.[].apk.path' "$set_dir/releases.json"); do
  status=$(curl -sS -o /dev/null -w '%{http_code}' "$base/$kept")
  [ "$status" = 200 ] || fail "the kept release $kept answers $status"
done
for path in /downloads/android/ /downloads/android/releases.json /downloads/android/index.html \
  /downloads/android/my-home-staging-9.9.9.apk /downloads/android/other.apk /downloads/ /latest.conf; do
  status=$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:18080$path")
  [ "$status" = 404 ] || fail "$path answers $status, not 404"
done
echo "PASS distribution image for $environment"
