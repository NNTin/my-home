#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

out=$("$scripts/ai-image.sh" --help) || {
  echo "FAIL ai-image.sh --help: not exit 0"
  exit 1
}
first=${out%%$'\n'*}
if [[ $first != *ai-image.sh* ]]; then
  echo "FAIL ai-image.sh --help: the first line does not name it: $first"
  exit 1
fi
echo "ok   ai-image.sh --help"
