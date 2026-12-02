#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
failures=0

help_names_itself() {
  local name=$1 out
  if ! out=$("$scripts/$name" --help 2>/dev/null); then
    echo "FAIL $name --help: not exit 0"
    failures=$((failures + 1))
  elif [[ ${out%%$'\n'*} != "$name"* ]]; then
    echo "FAIL $name --help: the first line does not name it: ${out%%$'\n'*}"
    failures=$((failures + 1))
  else
    echo "ok   $name --help"
  fi
}

help_names_itself ai-image.sh
help_names_itself structure-check.sh
[[ $failures -eq 0 ]]
