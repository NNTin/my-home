#!/usr/bin/env bash
set -euo pipefail
skills=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
name=$1
shift
tsx=$skills/node_modules/.bin/tsx
if [[ ! -x $tsx ]]; then
  printf '%s.sh: the skills package is not installed: run pnpm install --frozen-lockfile --prefer-offline in %s\n' \
    "$name" "${skills%/.claude/skills}" >&2
  exit 1
fi
TSX_TSCONFIG_PATH=$skills/tsconfig.json exec "$tsx" "$skills/my-home-environments/src/bin/$name.ts" "$@"
