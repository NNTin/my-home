#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
chart=charts/my-home
values=$chart/ci/values.json
render() { helm template my-home "$chart" --namespace my-home --kube-version 1.36.4 -f "$values" "$@"; }
fail() { echo "FAIL $*" >&2; exit 1; }

helm lint "$chart" --strict --kube-version 1.36.4 -f "$values"
rendered=$(render)
if command -v kubeconform > /dev/null; then
  kubeconform -strict -summary -kubernetes-version 1.36.4 <<<"$rendered"
fi

! helm template my-home "$chart" > /dev/null 2>&1 || fail 'a chart without image digests rendered'
grep -q 'image: "ghcr.io/nntin/my-home-api@sha256:1111' <<<"$rendered" || fail 'api image is not pinned by digest'
grep -q 'image: "ghcr.io/nntin/my-home-web@sha256:2222' <<<"$rendered" || fail 'web image is not pinned by digest'

grep -q 'helm.sh/hook: pre-install,pre-upgrade' <<<"$rendered" || fail 'release hook missing'
grep -q 'command: \[node, dist/release.js\]' <<<"$rendered" || fail 'production hook must run the release job'
grep -A1 'name: HOME_FILES' <<<"$rendered" | grep -q 'value: "home.json"$' || fail 'production must sync only home.json'
! grep -q 'ALLOW_DATABASE_RESET' <<<"$rendered" || fail 'reset allowed by default'
! grep -q 'RESET_PUBLIC' <<<"$rendered" || fail 'production resets public'
grep -A1 'name: MIGRATE_ON_START' <<<"$rendered" | grep -q '"false"' || fail 'api migrates on start'
grep -A1 'name: AGENT_USERNAMES' <<<"$rendered" | grep -q '"nntin-bot"' || fail 'agent usernames not rendered'
grep -A1 'livenessProbe:' <<<"$rendered" | grep -q '/api/health/live' || fail 'api liveness must use /api/health/live'
grep -A1 'readinessProbe:' <<<"$rendered" | grep -q 'path: /api/health,' || fail 'api readiness must use /api/health'
chart_version=$(awk '$1 == "version:" { gsub(/"/, "", $2); print $2 }' "$chart/Chart.yaml")
[[ $(grep -A1 'name: APP_RELEASE' <<<"$rendered" | grep -c "value: \"$chart_version\"") -eq $(grep -c 'name: APP_COMMIT' <<<"$rendered") ]] || fail 'every pod that states the commit must state the chart version as APP_RELEASE'

staging=$(render --set database.resetOnDeploy=true)
grep -q 'command: \[node, dist/release.js\]' <<<"$staging" || fail 'staging hook must run the release job'
grep -A1 'name: ALLOW_DATABASE_RESET' <<<"$staging" | grep -q '"true"' || fail 'staging reset not allowed'
grep -A1 'name: RESET_PUBLIC' <<<"$staging" | grep -q '"true"' || fail 'staging does not reset public'
grep -A1 'name: HOME_FILES' <<<"$staging" | grep -q 'value: "home.json"$' || fail 'staging must sync only home.json'
grep -A1 'name: PURGE_HOMES' <<<"$staging" | grep -q 'value: "mock-home"$' || fail 'staging must purge mock-home'
! grep -q 'PURGE_HOMES' <<<"$rendered" || fail 'production purges a home'

custom=$(render --set 'homes.files={other-home.json}')
grep -A1 'name: HOME_FILES' <<<"$custom" | grep -q 'value: "other-home.json"$' || fail 'homes.files not rendered'

! grep -qE 'kind: (NetworkPolicy|Namespace|HTTPRoute|Ingress)' <<<"$rendered" || fail 'chart renders infrastructure kinds'
echo 'PASS chart contract'
