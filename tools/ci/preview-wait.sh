#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

usage_text() {
  cat <<'USAGE'
preview-wait.sh <host> [<commit> <release>]

Waits until a pull request's preview answers on its public host, so that no check starts before it does:
1. the host has its DNS record. Cloudflare's resolver is asked over HTTPS: the runner's own resolver must not
   be asked before the record exists, or it remembers that the name is missing;
2. with <commit> and <release>: https://<host>/api/health/live (public) states both, through the tunnel,
   PREVIEW_WAIT_STEADY (15) times in a row: a tunnel a few seconds old answers from one of Cloudflare's
   locations while another still answers 530, and one good answer would let a check start into that;
3. and, with a GitHub token for the site (GH_TOKEN), the page states both too, in /commit.txt and /release.txt,
   asked as a check asks (site-curl.sh preview).
Every step is a poll with one deadline for all of them, PREVIEW_WAIT_SECONDS (600) from the start, a try every
PREVIEW_WAIT_INTERVAL (1) seconds; it prints the seconds each step took ("time  preview/<step> N s").
SITE_CURL names another site-curl.sh (the tests).
Exit 0 when the preview answers, 1 when it does not within the deadline, 2 on a usage error.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}
[[ $# -eq 1 || $# -eq 3 ]] || {
  usage_text >&2
  exit 2
}
host=$1 commit=${2-} release=${3-}
limit=${PREVIEW_WAIT_SECONDS:-600}
interval=${PREVIEW_WAIT_INTERVAL:-1}
site_curl=${SITE_CURL:-$here/../../.claude/skills/my-home-environments/scripts/site-curl.sh}
started=$(date +%s)

until_true() {
  local what=$1 step=$2 from
  shift 2
  from=$(date +%s)
  while ! "$@"; do
    if (($(date +%s) - started >= limit)); then
      echo "::error::$host: $what after $limit s. Last seen: ${seen:-nothing}. See the preview job of this run."
      exit 1
    fi
    sleep "$interval"
  done
  echo "time  preview/$step $(($(date +%s) - from)) s"
}

steady=${PREVIEW_WAIT_STEADY:-15}
until_steady() {
  local what=$1 step=$2 from streak=0
  shift 2
  from=$(date +%s)
  while :; do
    if "$@"; then streak=$((streak + 1)); else streak=0; fi
    ((streak < steady)) || break
    if (($(date +%s) - started >= limit)); then
      echo "::error::$host: $what after $limit s. Last seen: ${seen:-nothing}. It has to answer $steady times in a row. See the preview job of this run."
      exit 1
    fi
    sleep "$interval"
  done
  echo "time  preview/$step $(($(date +%s) - from)) s"
}

seen=''
resolves() {
  local answers
  answers=$(curl -fsS --max-time 10 -H 'accept: application/dns-json' \
    "https://cloudflare-dns.com/dns-query?name=$host&type=A" | jq '.Answer | length' 2>/dev/null) || answers=0
  seen="$answers DNS answers"
  ((${answers:-0} > 0))
}
api_runs() {
  local json
  json=$(curl -fsS --max-time 10 -A 'Mozilla/5.0 (my-home CI)' "https://$host/api/health/live" 2>/dev/null) || json=
  seen="the api stated $(jq -c '{commit, release}' <<<"$json" 2>/dev/null || echo nothing)"
  [[ $(jq -r '.commit // empty' <<<"$json" 2>/dev/null) == "$commit" &&
    $(jq -r '.release // empty' <<<"$json" 2>/dev/null) == "$release" ]]
}
page_runs() {
  local page_commit page_release
  page_commit=$(PREVIEW_HOST=$host "$site_curl" preview /commit.txt 2>/dev/null | tr -d '[:space:]') || page_commit=
  page_release=$(PREVIEW_HOST=$host "$site_curl" preview /release.txt 2>/dev/null | tr -d '[:space:]') || page_release=
  seen="the page stated ${page_commit:-nothing} as ${page_release:-nothing}"
  [[ $page_commit == "$commit" && $page_release == "$release" ]]
}

until_true 'has no DNS record' dns resolves
if [[ -n $commit ]]; then
  until_steady "its api does not state $commit as $release" api api_runs
  if [[ -n ${GH_TOKEN:-} ]]; then
    until_true "its page does not state $commit as $release" page page_runs
  fi
fi
echo "time  preview/public $(($(date +%s) - started)) s"
echo "https://$host answers${commit:+ as $commit, release $release}"
