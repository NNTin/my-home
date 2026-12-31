#!/usr/bin/env bash
set -euo pipefail
: "${EDGE_UPSTREAM:?}" "${EDGE_PORT:?}" "${LOG:?}" "${REVISION:?}"
nohup node tools/ci/edge-stand-in.mjs > "$LOG" 2>&1 &
local=http://127.0.0.1:$EDGE_PORT
deadline=$((SECONDS + 60))
until live=$(curl -fsS --max-time 5 "$local/api/health/live"); do
  [ "$SECONDS" -lt "$deadline" ] || { echo "::error::the stand-in on $EDGE_PORT did not answer within 60 s"; cat "$LOG"; exit 1; }
  sleep 1
done
[ "$(jq -r .commit <<<"$live")" = "$REVISION" ] || { echo "::error::the cluster behind $EDGE_PORT runs $(jq -r .commit <<<"$live"), not $REVISION"; exit 1; }
echo "the cluster behind $EDGE_PORT runs $REVISION as ${PREVIEW_RELEASE:-?} behind the stand-in"
