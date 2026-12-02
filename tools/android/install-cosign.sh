#!/usr/bin/env bash
set -euo pipefail
dir=${1:?usage: install-cosign.sh <directory>}
version=v3.1.6
sha256=318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6
mkdir -p "$dir"
curl -fsSL --retry 3 -o "$dir/cosign" "https://github.com/sigstore/cosign/releases/download/$version/cosign-linux-amd64"
echo "$sha256  $dir/cosign" | sha256sum -c - >&2
chmod +x "$dir/cosign"
echo "$dir/cosign"
