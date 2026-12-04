#!/usr/bin/env bash
set -euo pipefail
target=${1:?usage: fetch-classifier.sh <file>}
commit=348ec3aa3b06eaa40d4988bca8b73f475d5b0a48
sha256=9400671e04685f5277edd3052a311cc51533de9da94255c52ebde1e18484c77c
mkdir -p "$(dirname "$target")"
curl -fsSL --retry 3 -o "$target" \
  "https://raw.githubusercontent.com/googlesamples/mlkit/$commit/android/vision-quickstart/app/src/main/assets/custom_models/object_labeler.tflite"
echo "$sha256  $target" | sha256sum -c - >&2
