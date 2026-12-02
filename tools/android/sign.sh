#!/usr/bin/env bash
set -euo pipefail
[ $# -eq 5 ] || { echo 'usage: sign.sh <unsigned.apk> <signed.apk> <keystore> <password file> <build-tools>' >&2; exit 2; }
unsigned=$1 signed=$2 keystore=$3 password=$4 tools=$5
"$tools/zipalign" -c 4 "$unsigned"
"$tools/apksigner" sign \
  --ks "$keystore" --ks-type PKCS12 --ks-key-alias release \
  --ks-pass "file:$password" --key-pass "file:$password" \
  --out "$signed" "$unsigned"
"$tools/apksigner" verify "$signed"
