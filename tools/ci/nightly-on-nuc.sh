#!/usr/bin/env bash
exec "${AO_HEAVY:-ao-heavy}" node "$(dirname "${BASH_SOURCE[0]}")/nightly-on-nuc.mjs" "$@"
