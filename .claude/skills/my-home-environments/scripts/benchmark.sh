#!/usr/bin/env bash
set -euo pipefail
scripts=$(dirname "${BASH_SOURCE[0]}")
case ${1-} in
  -h | --help) exec node "$scripts/benchmark.mjs" --help ;;
  '' | --*) node "$scripts/benchmark.mjs" --help >&2; exit 2 ;;
esac
environment=$1
shift
exec "$scripts/with-site-token.sh" "$environment" -- node "$scripts/benchmark.mjs" "$@"
