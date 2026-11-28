#!/usr/bin/env bash
# docs-only.sh <base> <head>
# docs-only.sh --files            (the changed paths on stdin, one per line)
#
# Whether a pull request changes documentation only, so CI can skip its deploy and browser checks on staging.
# Compares <head> with its merge base with <base> (every commit of the pull request, not only the last push),
# a rename counting as its old and its new path. An allow-list: every path must be one of
#   docs/**                                  the project docs
#   *.md at the repository root, CLAUDE.md   AGENTS.md, README.md
#   .claude/skills/**/*.md                   the skills' texts, but not under a scripts/ or tests/ folder
#   packages/sakuga-vfx/AGENTS.md
# Not on it, on purpose: data/** (what the views draw), apps/web/src/finishes/ASSETS.md (a test reads it),
# images under apps/web/public, .github/**, charts/**, any package.json.
# Prints the paths, then `docs-only` or `not docs-only: <path>` on the last line.
# Exit 0 documentation only; 1 anything else runs everything: another file, an empty diff, or an error.
set -uo pipefail

usage() {
  sed -n '2,15s/^# \{0,1\}//p' "$0" >&2
  exit 1
}

# documentation <path>: whether the path is on the allow-list.
documentation() {
  case "$1" in
    .claude/skills/*/scripts/* | .claude/skills/*/tests/*) return 1 ;;
    docs/*) return 0 ;;
    */*.md) [[ $1 == .claude/skills/*.md || $1 == packages/sakuga-vfx/AGENTS.md ]] ;;
    *.md) return 0 ;;
    *) return 1 ;;
  esac
}

case "${1:-}" in
  --files)
    [[ $# -eq 1 ]] || usage
    files=$(cat) || exit 1
    ;;
  -* | '') usage ;;
  *)
    [[ $# -eq 2 ]] || usage
    base=$(git merge-base "$1" "$2") || {
      echo "not docs-only: no merge base of $1 and $2"
      exit 1
    }
    files=$(git diff --name-only --no-renames "$base" "$2" --) || {
      echo "not docs-only: the diff could not be read"
      exit 1
    }
    ;;
esac

if [[ -z ${files//[[:space:]]/} ]]; then
  echo "not docs-only: no file changed"
  exit 1
fi
while IFS= read -r path; do
  [[ -n $path ]] || continue
  echo "$path"
  if ! documentation "$path"; then
    echo "not docs-only: $path"
    exit 1
  fi
done <<<"$files"
echo docs-only
