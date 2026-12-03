#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

usage_text() {
  cat <<'USAGE'
staging-checks.sh <walk|camera|compass|light|mobile|catalog|visual-diff|mcp|mcp-app> <commit> [--out DIR] [--shard I/N]

One of the checks of a pull request on staging, as CI runs them after the deploy (the `staging-checks`
job of .github/workflows/ci.yml). All but mcp are browser checks and read-only; mcp uses no browser, and
creates an access key and revokes it, as mcp-app does for its browser. Staging is shared and the latest deploy wins, so the check only
counts when staging ran <commit> (the full sha) before and after it. "Ran" is the api (/api/health/live) and
the page (/commit.txt of the web image) both: the two roll one after the other, and for a while the old page
is served beside the new api. With STAGING_RELEASE set (the chart version the deploy published), "ran" also
means that release (the chart version and its digest), in the api's /api/health/live and the page's /release.txt: a deploy of a commit staging
already ran is a rollout of its own. Before the check the script waits for all of it, at most
STAGING_SETTLE_TRIES (60) times STAGING_SETTLE_SLEEP (5) seconds:
  walk         walk-smoke.sh
  camera       camera-smoke.sh (taking a photo in walk mode on a phone, with a fake camera; nothing is stored)
  compass      compass-smoke.sh (Sensors and Manual with mocked sensor events; nothing is stored)
  light        light-smoke.sh (walking through an inner door and out of the apartment, on a phone and a desktop
               screen: the picture's brightness and the light state at every stop)
  mobile       mobile-smoke.sh (phone layout, frame loop and budgets, named views, section, "Save image")
  catalog      catalog-smoke.sh (the catalogue, every piece page in 3D with its dimensions, sections, thumbnails,
               the playground; its screenshots can show photos and stay on the runner)
  mcp          mcp.sh check (no browser, seconds: the edge lets /api/mcp through, initialize, tools/list against
               the contract golden of the commit, get_home, and the access key it made for that is revoked; skipped with a
               warning while the edge still asks for a login there, failed for that with MCP_EDGE=required)
  mcp-app      mcp-app-smoke.sh (the MCP App's viewer in a sandboxed frame that plays the AI client's host, at a
               desktop's and a phone's size: it settles on the kitchen, a room button moves it and tells the
               model, the frame makes no request; it makes an access key and revokes it)
  visual-diff  visual-diff.sh shoot, twice, and compare: every view must come out byte-identical both times,
               except orbit-180 (a drag view whose camera angle is known to vary now and then). It counts only
               if the placements, overrides and notes on staging (the seed export) stayed the same meanwhile
--shard I/N runs one shard of light, mobile, catalog or visual-diff (parts.mjs balances them by shard-weights.json; each
part is in exactly one shard), with its own reads of the commit and the data before and after.
CHECK_ENV=preview runs it on a pull request's own cluster (PREVIEW_HOST; docs/deployment.md § The preview of a
pull request) instead of staging: the same checks, the same counting.
The canvas shots and the smoke's screenshot go to DIR (default: a new temp directory), and the result and name
of every check to DIR/<check>.names; with GITHUB_STEP_SUMMARY set, the result is appended to it as Markdown.
Exit 0 passed, 1 the check failed or a tool is missing, 6 not counted: staging ran another commit before or
after, or its data was edited during a visual-diff.
USAGE
}

usage() {
  usage_text >&2
  exit 1
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

[[ $# -ge 2 ]] || usage
check=$1 commit=$2
shift 2
out='' shard=''
while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --out) out=$2 ;;
    --shard) shard=$2 ;;
    *) usage ;;
  esac
  shift 2
done
case "$check" in
  walk | camera | compass | light | mobile | catalog | visual-diff | mcp | mcp-app) ;;
  *) usage ;;
esac
if [[ -n $shard ]]; then
  [[ $check != walk && $check != camera && $check != compass && $check != mcp && $check != mcp-app ]] || die "$check is not sharded"
  if ! [[ $shard =~ ^([0-9]+)/([0-9]+)$ ]] || ((BASH_REMATCH[1] < 1 || BASH_REMATCH[1] > BASH_REMATCH[2])); then
    die "--shard must be I/N with 1 <= I <= N, e.g. 2/4"
  fi
fi
name=$check${shard:+ $shard}
shard_args=()
[[ -z $shard ]] || shard_args=(--shard "$shard")
require_tools jq node
out=${out:-$(mktemp -d)}
mkdir -p "$out"
[[ $out == /* ]] || out="$PWD/$out"

summary() {
  [[ -n ${GITHUB_STEP_SUMMARY:-} ]] || return 0
  cat >>"$GITHUB_STEP_SUMMARY"
}

site_curl=${SITE_CURL:-$script_dir/site-curl.sh}
checks_dir=${STAGING_CHECKS_SCRIPTS:-$script_dir}

release=${STAGING_RELEASE:-}
where=${CHECK_ENV:-staging}
case "$where" in staging | preview) ;; *) die "CHECK_ENV must be staging or preview, not '$where'" ;; esac

live() {
  "$site_curl" "$where" /api/health/live
}

page_text() {
  "$site_curl" "$where" "$1" | tr -d '[:space:]' | cut -c1-64
}

settle_tries=${STAGING_SETTLE_TRIES:-60}
settle_sleep=${STAGING_SETTLE_SLEEP:-5}

same_commit() {
  local now page api_release='' page_release='' json tries=1 try
  [[ $1 != before ]] || tries=$settle_tries
  for ((try = 1; try <= tries; try++)); do
    json=$(live) || json=
    now=$(jq -r '.commit // empty' <<<"$json" 2>/dev/null) || now=
    page=$(page_text /commit.txt) || page=
    if [[ -n $release ]]; then
      api_release=$(jq -r '.release // empty' <<<"$json" 2>/dev/null) || api_release=
      page_release=$(page_text /release.txt) || page_release=
    fi
    if [[ $now == "$commit" && $page == "$commit" ]]; then
      [[ -z $release || ($api_release == "$release" && $page_release == "$release") ]] && return 0
    fi
    ((try == tries)) || sleep "$settle_sleep"
  done
  local ran="${now:-an unknown commit} (its page: ${page:-unknown})"
  [[ -z $release ]] || ran="$ran, release ${api_release:-unknown} (its page: ${page_release:-unknown})"
  printf '### %s on %s: not counted\n\nIt ran %s %s the check, not %s%s: another deploy came first, or this one has not rolled out yet. Run the job again once this commit is deployed.\n' \
    "$name" "$where" "$ran" "$1" "$commit" "${release:+ (release $release)}" | summary
  warn "$where runs $ran $1 the check, not $commit${release:+ (release $release)}: another deploy came first, run it again"
  exit 6
}

data_mark() {
  "$checks_dir/seed.sh" "$where" export --unchecked | sha256sum | cut -d' ' -f1
}

same_data() {
  local now
  now=$(data_mark) || now=
  [[ -n $now && $now == "$1" ]] && return 0
  printf '### %s on %s: not counted\n\nThe placements, overrides or notes there were changed while the views were shot (someone edited them there), so the two shoots show different data. Run the job again.\n' \
    "$name" "$where" | summary
  warn "the placements, overrides or notes on $where changed during the check: not counted, run it again"
  exit 6
}

same_commit before
edge_location() {
  "$site_curl" "$where" /cdn-cgi/trace 2>/dev/null | sed -n 's/^colo=\([A-Z]\{3\}\)\r\{0,1\}$/\1/p' | head -n1
}
SITE_EDGE_LOCATION=$(edge_location) || SITE_EDGE_LOCATION=
export SITE_EDGE_LOCATION=${SITE_EDGE_LOCATION:-not known}
echo "edge  $where is served to this machine by Cloudflare's location $SITE_EDGE_LOCATION"
mark=''
if [[ $check == visual-diff ]]; then
  mark=$(data_mark) || die "could not read the seed of $where"
fi
log="$out/$check.log"
export CHECK_NAMES="$out/$check.names"
: >"$CHECK_NAMES"
status=0
started=$(date +%s.%N)
case "$check" in
  walk) "$checks_dir/walk-smoke.sh" "$where" --out "$out/walk.png" >"$log" 2>&1 || status=$? ;;
  camera) "$checks_dir/camera-smoke.sh" "$where" --out "$out/camera.png" >"$log" 2>&1 || status=$? ;;
  compass) "$checks_dir/compass-smoke.sh" "$where" --out "$out/compass.png" >"$log" 2>&1 || status=$? ;;
  mcp) "$checks_dir/mcp.sh" "$where" check >"$log" 2>&1 || status=$? ;;
  mcp-app) "$checks_dir/mcp-app-smoke.sh" "$where" --out "$out/mcp-app.png" >"$log" 2>&1 || status=$? ;;
  light) "$checks_dir/light-smoke.sh" "$where" "${shard_args[@]}" >"$log" 2>&1 || status=$? ;;
  mobile) "$checks_dir/mobile-smoke.sh" "$where" --out "$out/mobile.png" "${shard_args[@]}" >"$log" 2>&1 || status=$? ;;
  catalog)
    SITE_TOKEN_MIN_TTL=${SITE_TOKEN_MIN_TTL:-2700} \
      "$checks_dir/catalog-smoke.sh" "$where" --out "$out/catalog.png" "${shard_args[@]}" >"$log" 2>&1 || status=$?
    ;;
  visual-diff)
    {
      "$checks_dir/visual-diff.sh" "$where" shoot --out "$out/first" "${shard_args[@]}" | sed 's|^time  |time  first/|' &&
        "$checks_dir/visual-diff.sh" "$where" shoot --out "$out/second" "${shard_args[@]}" | sed 's|^time  |time  second/|'
    } >"$log" 2>&1 || status=$?
    if [[ $status -eq 0 ]]; then
      "$checks_dir/visual-diff.sh" compare "$out/first" "$out/second" >"$out/compare.md" 2>>"$log" || true
      cat "$out/compare.md" >>"$log"
      grep -q '^| ' "$out/compare.md" || status=1
      if grep '| DIFFERS |' "$out/compare.md" | grep -qv '^| orbit-180 |'; then status=1; fi
    fi
    ;;
esac
awk -v a="$started" -v b="$(date +%s.%N)" -v c="$check${shard:+/$shard}" 'BEGIN { printf "time  %s %.1f s\n", c, b - a }' >>"$log"
cat "$log"
same_commit after
[[ -z $mark ]] || same_data "$mark"

verdict=passed
[[ $status -eq 0 ]] || verdict=FAILED
{
  printf '### %s on %s at %s: %s\n\n' "$name" "$where" "${commit:0:7}" "$verdict"
  grep -m1 '^shard  ' "$log" | sed 's/^shard  /Shard: /; s/$/\n/' || true
  if [[ $check == visual-diff && -s $out/compare.md ]]; then
    printf 'Two shoots of every view, compared (orbit-180 may differ):\n\n'
    cat "$out/compare.md"
  else
    printf '%s checks passed.\n\n' "$(grep -c '^ok ' "$log" || true)"
    grep -E '^(FAIL|FAILED|skip) ' "$log" | sed 's/^/- /' || true
  fi
  printf '\n'
  printf '<details><summary>Time per part</summary>\n\n| Part | Seconds |\n| --- | --- |\n'
  awk '$1 == "time" { printf "| %s | %s |\n", $2, $3 }' "$log"
  printf '\n</details>\n\n'
} | summary
exit "$status"
