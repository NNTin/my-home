#!/usr/bin/env bash
# Offline tests for docs-only.sh: which pull requests may skip the deploy and the browser checks on staging.
# Run: .claude/skills/my-home-environments/tests/docs-only.test.sh
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pass=0 fail=0
check() {
  local name=$1
  shift
  if "$@"; then
    pass=$((pass + 1))
    echo "ok    $name"
  else
    fail=$((fail + 1))
    echo "FAIL  $name"
  fi
}

# skips <paths...>: docs-only.sh --files says documentation only for these changed paths.
skips() {
  printf '%s\n' "$@" | "$scripts/docs-only.sh" --files >"$work/out" 2>&1 && tail -n1 "$work/out" | grep -qx docs-only
}
runs() { ! skips "$@"; }

check 'a doc' skips docs/deployment.md
check 'a design doc and its image' skips docs/design/hud/notes.md docs/design/hud/mock-phone.jpg
check 'AGENTS.md, README.md and CLAUDE.md at the root' skips AGENTS.md README.md CLAUDE.md
check "a skill's text" skips .claude/skills/my-home-environments/SKILL.md
check "a skill's reference" skips .claude/skills/my-home-photo-modelling/references/measuring.md
check "the HUD package's AGENTS.md" skips packages/sakuga-vfx/AGENTS.md

check 'a doc plus one source file' runs docs/deployment.md apps/web/src/main.tsx
check 'a source file alone' runs apps/web/src/main.tsx
check 'a .md under a skill'"'"'s scripts/' runs .claude/skills/my-home-environments/scripts/notes.md
check 'a .md under a skill'"'"'s tests/' runs .claude/skills/my-home-environments/tests/README.md
check 'a skill script' runs .claude/skills/my-home-environments/scripts/staging-checks.sh
check 'the finish manifest (a test reads it)' runs apps/web/src/finishes/ASSETS.md
check "another package's README" runs packages/sakuga-vfx/button/README.md
check 'the home or its seed' runs data/homes/home.seed.json
check 'the workflow' runs .github/workflows/ci.yml
check 'the chart' runs charts/my-home/values.yaml
check 'a package.json' runs package.json
check 'an image of the app' runs apps/web/public/icons/icon-192.png
check 'an empty list' runs
check 'a list of blank lines' runs '' ' '
names_the_file() { printf 'docs/a.md\napps/x.ts\n' | { "$scripts/docs-only.sh" --files || true; } | tail -n1 | grep -qx 'not docs-only: apps/x.ts'; }
check 'the verdict names the file that is not documentation' names_the_file

# A repository: main, and a branch with several commits.
repo=$work/repo
git init -q -b main "$repo"
g() { git -C "$repo" -c user.name=t -c user.email=t@t -c commit.gpgsign=false "$@"; }
mkdir -p "$repo/docs" "$repo/apps"
echo a >"$repo/docs/a.md"
echo x >"$repo/apps/x.ts"
echo y >"$repo/apps/y.ts"
g add -A && g commit -qm base
diffs() { (cd "$repo" && "$scripts/docs-only.sh" main "$1" >"$work/out" 2>&1); }
runs_all() { ! diffs "$1"; }
unknown_base_runs() { ! (cd "$repo" && "$scripts/docs-only.sh" no-such-ref docs >/dev/null 2>&1); }

g checkout -qb docs
echo b >>"$repo/docs/a.md" && g commit -qam one
echo c >"$repo/README.md" && g add -A && g commit -qm two
check 'a branch of doc commits skips' diffs docs
g checkout -qb then-code
echo z >>"$repo/apps/x.ts" && g commit -qam code
echo d >>"$repo/docs/a.md" && g commit -qam 'docs again'
check 'a source change in an earlier commit runs, though the last push is docs only' runs_all then-code

g checkout -q main
g checkout -qb rename
g mv apps/y.ts docs/y.md && g commit -qm rename
check 'a source file renamed into docs/ runs (its old path counts)' runs_all rename
g checkout -q main
g checkout -qb delete
g rm -q apps/x.ts && g commit -qm delete
check 'a deleted source file runs' runs_all delete
g checkout -q main
g checkout -qb nothing
check 'a branch without changes runs' runs_all nothing
g checkout -q main
echo e >>"$repo/apps/x.ts" && g commit -qam 'main moves on'
check 'a change on main since the branch left it does not count' diffs docs
check 'an unknown base runs' unknown_base_runs

code=0
"$scripts/docs-only.sh" >/dev/null 2>&1 || code=$?
check 'no argument is a usage error (runs everything)' test "$code" -eq 1

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
