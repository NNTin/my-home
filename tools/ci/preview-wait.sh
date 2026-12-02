#!/usr/bin/env bash
set -euo pipefail

usage_text() {
  cat <<'USAGE'
preview-wait.sh <host>

Waits until the preview's host has its DNS record, asking Cloudflare's resolver over HTTPS. A check must not
ask the runner's own resolver before the record exists: it would remember that the name does not exist, and
the check would never reach the preview.
Environment: PREVIEW_WAIT_TRIES (120) and PREVIEW_WAIT_SLEEP (5) seconds between them.
Exit 0 when the name resolves, 1 when it does not within the tries, 2 on a usage error.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -eq 1 ]] || {
  usage_text >&2
  exit 2
}
host=$1
tries=${PREVIEW_WAIT_TRIES:-120}
pause=${PREVIEW_WAIT_SLEEP:-5}
for ((try = 1; try <= tries; try++)); do
  answers=$(curl -fsS --max-time 10 -H 'accept: application/dns-json' \
    "https://cloudflare-dns.com/dns-query?name=$host&type=A" | jq '.Answer | length' 2>/dev/null) || answers=0
  if ((${answers:-0} > 0)); then
    echo "$host resolves (try $try)"
    exit 0
  fi
  ((try == tries)) || sleep "$pause"
done
echo "::error::$host has no DNS record after $((tries * pause)) s: the preview job of this run did not open its tunnel (see that job)"
exit 1
