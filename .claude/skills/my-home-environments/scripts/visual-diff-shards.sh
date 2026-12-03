#!/usr/bin/env bash
exec "$(dirname "${BASH_SOURCE[0]}")/node.sh" visual-diff-shards "$@"
