#!/usr/bin/env bash
set -euo pipefail
dir=${1:?usage: ktlint.sh <directory>}
version=1.8.0
sha256=a3fd620207d5c40da6ca789b95e7f823c54e854b7fade7f613e91096a3706d75
mkdir -p "$dir"
curl -fsSL --retry 3 -o "$dir/ktlint" "https://github.com/pinterest/ktlint/releases/download/$version/ktlint"
echo "$sha256  $dir/ktlint" | sha256sum -c - >&2
chmod +x "$dir/ktlint"
cd "$(dirname "$0")/../../apps/android"
"$dir/ktlint" --relative '**/*.kt' '**/*.kts' '!**/build/**'
