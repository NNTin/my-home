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
grep -A1 'name: ANDROID_PRINCIPAL_HEADER' <<<"$rendered" | grep -q 'value: "username"' || fail 'the Android principal header is not the username by default'
[[ $(grep -A5 'name: ANDROID_CONTEXT_SIGNING_KEY' <<<"$rendered" | grep -c 'optional: true') -eq $(grep -c 'name: AGENT_USERNAMES' <<<"$rendered") ]] || fail 'an api pod must start without the Android context key'
! grep -A2 'name: ANDROID_CONTEXT_SIGNING_KEY' <<<"$rendered" | grep -q 'value:' || fail 'the Android context key is written into the chart'
! grep -qE 'name: (MCP_ENABLED|MCP_APP_ENABLED|PUBLIC_ORIGIN|ENVIRONMENT_NAME|RENDER_URL)' <<<"$rendered" || fail 'a chart without an environment sets MCP'
! grep -q 'my-home-render' <<<"$rendered" || fail 'a chart without an environment runs the render service'
for environment in staging production; do
  stamped=$(render --set "environment=$environment")
  [[ $environment == staging ]] && origin=https://home-staging.nntin.xyz enabled=true app=true
  [[ $environment == production ]] && origin=https://home.nntin.xyz enabled=true app=true
  [[ $(grep -A1 'name: ENVIRONMENT_NAME' <<<"$stamped" | grep -c "value: \"$environment\"") -eq $(grep -c 'name: AGENT_USERNAMES' <<<"$stamped") ]] || fail "$environment: every api pod must state its environment"
  [[ $(grep -A1 'name: PUBLIC_ORIGIN' <<<"$stamped" | grep -c "value: \"$origin\"") -eq $(grep -c 'name: AGENT_USERNAMES' <<<"$stamped") ]] || fail "$environment: public origin is not $origin"
  [[ $(grep -A1 'name: MCP_ENABLED' <<<"$stamped" | grep -c "value: \"$enabled\"") -eq $(grep -c 'name: AGENT_USERNAMES' <<<"$stamped") ]] || fail "$environment: MCP_ENABLED is not $enabled"
  [[ $(grep -A1 'name: MCP_APP_ENABLED' <<<"$stamped" | grep -c "value: \"$app\"") -eq $(grep -c 'name: AGENT_USERNAMES' <<<"$stamped") ]] || fail "$environment: MCP_APP_ENABLED is not $app"
  grep -q 'image: "ghcr.io/nntin/my-home-render@sha256:3333' <<<"$stamped" || fail "$environment: render image is not pinned by digest"
  [[ $(grep -A1 'name: RENDER_URL' <<<"$stamped" | grep -c 'value: "http://my-home-render:3100"') -eq $(grep -c 'name: AGENT_USERNAMES' <<<"$stamped") ]] || fail "$environment: every api pod must know the render service"
  [[ $(grep -c '^kind: NetworkPolicy' <<<"$stamped") -eq 1 ]] || fail "$environment: the render service needs its one network policy"
  policy=$(awk -v RS='\n---\n' '/kind: NetworkPolicy/' <<<"$stamped")
  grep -q 'app.kubernetes.io/component: render' <<<"$policy" || fail "$environment: the network policy must select the render pod"
  grep -q 'policyTypes: \[Ingress, Egress\]' <<<"$policy" || fail "$environment: the network policy must hold both directions"
  grep -q 'egress: \[\]' <<<"$policy" || fail "$environment: the render pod must have no way out"
  ! grep -qE 'kind: (Namespace|HTTPRoute|Ingress)$' <<<"$stamped" || fail "$environment: chart renders infrastructure kinds"
  awk -v RS='\n---\n' '/name: my-home-render\n/ && /kind: Deployment/' <<<"$stamped" | grep -q 'rollingUpdate: {maxSurge: 0, maxUnavailable: 1}' ||
    fail "$environment: the render pod must be replaced, not doubled, while it rolls"
  node tools/chart-upgrade-requests.mjs --budget-of "$chart/ci/upgrade-budget.json" "$environment" <<<"$stamped" > /dev/null ||
    fail "$environment: an upgrade asks more of the namespace than its budget in $chart/ci/upgrade-budget.json"
done
! render --set environment=development > /dev/null 2>&1 || fail 'an unknown environment rendered'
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

distribution=charts/my-home-android-distribution
helm lint "$distribution" --strict --kube-version 1.36.4 -f "$distribution/ci/values.json"
served=$(helm template android "$distribution" --namespace my-home --kube-version 1.36.4 -f "$distribution/ci/values.json")
if command -v kubeconform > /dev/null; then
  kubeconform -strict -summary -kubernetes-version 1.36.4 <<<"$served"
fi
grep -q 'image: "ghcr.io/nntin/my-home-android-distribution@sha256:4444' <<<"$served" || fail 'distribution image is not pinned by digest'
grep -q 'my-home/environment: "staging"' <<<"$served" || fail 'distribution does not state its environment'
grep -q 'readOnlyRootFilesystem: true' <<<"$served" || fail 'distribution root filesystem is writable'
! helm template android "$distribution" > /dev/null 2>&1 || fail 'a distribution chart without environment and digest rendered'
! helm template android "$distribution" --set environment=staging > /dev/null 2>&1 || fail 'a distribution chart without an image digest rendered'
! helm template android "$distribution" -f "$distribution/ci/values.json" --set environment=preview > /dev/null 2>&1 || fail 'a distribution chart for an unknown environment rendered'
! grep -qE 'kind: (Namespace|HTTPRoute|Ingress|Secret)$' <<<"$served" || fail 'distribution chart renders infrastructure kinds'
stamped=$(mktemp -d)
cp -r "$distribution" "$stamped/chart"
node tools/android/cli.mjs stamp-chart "$stamped/chart/values.yaml" production "sha256:$(printf '5%.0s' {1..64})" > /dev/null
helm template android "$stamped/chart" --kube-version 1.36.4 | grep -q 'image: "ghcr.io/nntin/my-home-android-distribution@sha256:5555' || fail 'a stamped distribution chart does not deploy its digest'
rm -rf "$stamped"
echo 'PASS distribution chart contract'
