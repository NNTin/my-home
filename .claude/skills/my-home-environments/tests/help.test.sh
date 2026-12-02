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

help_names_itself camera-smoke.sh
help_names_itself catalog-smoke.sh
help_names_itself compass-smoke.sh
help_names_itself light-smoke.sh
help_names_itself mcp.sh
help_names_itself mcp-app-smoke.sh
help_names_itself mcp-app-host.sh
help_names_itself docs-only.sh
help_names_itself env-status.sh
help_names_itself mobile-smoke.sh
help_names_itself photo-requests.sh
help_names_itself photos-copy.sh
help_names_itself photos.sh
help_names_itself raise-env-issue.sh
help_names_itself screenshot.sh
help_names_itself seed.sh
help_names_itself site-curl.sh
help_names_itself staging-checks-result.sh
help_names_itself staging-checks.sh
help_names_itself uses.sh
help_names_itself visual-diff.sh
help_names_itself walk-smoke.sh
help_names_itself with-site-token.sh

((failures == 0)) || exit 1
