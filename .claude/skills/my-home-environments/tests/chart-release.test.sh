#!/usr/bin/env bash
# shellcheck disable=SC2317,SC2329 # the helpers below are invoked through check()
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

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

pushed=$'Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595\nDigest: sha256:51c71a2e5d00de2ef202e1b87f3b30902f4bdacbbe74b9d42a81cccd0fb99ebf'
other=$'Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595\nDigest: sha256:fec48a24474d1a3e1617c1a1c6cba5d63e78ccd4e713a9d01ceb4d8fcb7fe91e'

release_of() { "$scripts/chart-release.sh" 0.1.0-staging.595 <<<"$1"; }
is() { [[ $(release_of "$1") == "$2" ]]; }
fails() { ! release_of "$1" >/dev/null 2>&1; }
check 'the release is the version and the first 12 digits of the digest, as Flux reports it' is "$pushed" 0.1.0-staging.595+51c71a2e5d00
check 'the same version pushed again has another release' is "$other" 0.1.0-staging.595+fec48a24474d
check 'an output without a digest fails' fails 'Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595'
check 'a digest that is not sha256 hex fails' fails 'Digest: sha256:xyz'
check 'no argument is a usage error' test "$("$scripts/chart-release.sh" </dev/null >/dev/null 2>&1 || echo $?)" -eq 2
check '--help says what it prints' grep -q 'first 12 hex digits' <("$scripts/chart-release.sh" --help)

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
