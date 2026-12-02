#!/usr/bin/env bash
set -euo pipefail
dir=${1:?usage: install-build-tools.sh <directory>}
archive=build-tools_r36.1_linux.zip
sha256=a7b5889e4a79fcf3b0976bef40d401f4240fb1eed891d9d91169da1111e11d78
mkdir -p "$dir"
curl -fsSL --retry 3 -o "$dir/$archive" "https://dl.google.com/android/repository/$archive"
echo "$sha256  $dir/$archive" | sha256sum -c - >&2
unzip -q "$dir/$archive" -d "$dir"
rm "$dir/$archive"
echo "$dir/android-16"
