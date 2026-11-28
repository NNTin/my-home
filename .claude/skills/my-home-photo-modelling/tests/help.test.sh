#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
failures=0

help_names_itself() {
  local name=$1 first out
  shift
  if ! out=$("$@" --help 2>/dev/null); then
    echo "FAIL $name --help: not exit 0"
    failures=$((failures + 1))
    return
  fi
  first=${out%%$'\n'*}
  if [[ $first != *"$name"* ]]; then
    echo "FAIL $name --help: the first line does not name it: $first"
    failures=$((failures + 1))
  else
    echo "ok   $name --help"
  fi
}

help_names_itself fetch.sh "$scripts/fetch.sh"
help_names_itself grid.sh "$scripts/grid.sh"
help_names_itself overlay-shots.sh "$scripts/overlay-shots.sh"
help_names_itself pose.sh "$scripts/pose.sh"
help_names_itself tools.sh "$scripts/tools.sh"
help_names_itself "Measure the model from one photo" python3 -I "$scripts/measure.py"

((failures == 0)) || exit 1
