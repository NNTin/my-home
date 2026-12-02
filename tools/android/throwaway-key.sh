#!/usr/bin/env bash
set -euo pipefail
dir=${1:?usage: throwaway-key.sh <directory>}
umask 077
mkdir -p "$dir"
printf '%s' "$(openssl rand -hex 16)" > "$dir/password"
openssl req -x509 -newkey rsa:4096 -sha256 -days 1 -nodes \
  -keyout "$dir/key.pem" -out "$dir/certificate.pem" -subj '/CN=throwaway' 2> /dev/null
openssl pkcs12 -export -name release -inkey "$dir/key.pem" -in "$dir/certificate.pem" \
  -out "$dir/release.keystore" -passout "file:$dir/password"
rm "$dir/key.pem"
openssl x509 -in "$dir/certificate.pem" -noout -fingerprint -sha256 | cut -d= -f2
