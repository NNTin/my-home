#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

usage_text() {
  cat <<'USAGE'
preview-up.sh

The temporary cluster of a pull request's checks (docs/deployment.md § The preview of a pull request): a kind
cluster in the runner with a Postgres, and the project's chart with the images this run published, installed as
Flux installs it on staging. The chart's own hook migrates the empty database and syncs the home and its seed
from git; nothing else is in it (no photos).
The web service is on http://127.0.0.1:30080; the edge stand-in (edge-stand-in.mjs) goes in front of it.
Environment:
  REVISION                  the commit, as the chart's app version
  PREVIEW_RELEASE           the chart's version, which the api and the page state as their release
  PREVIEW_HOST              the public host, for the api's public origin
  API_DIGEST, WEB_DIGEST, RENDER_DIGEST   the images of this run (sha256:…)
  REGISTRY_USER, REGISTRY_TOKEN   to pull them from ghcr.io
Needs kind, kubectl, helm and python3. The cluster runs the Kubernetes the chart is written for (its
kubeVersion; the same as tools/check-chart.sh), not whatever the runner's kind would create.
On a failure it prints the pods, their events and logs.
USAGE
}

[[ ${1-} != --help ]] || {
  usage_text
  exit 0
}

for name in REVISION PREVIEW_RELEASE PREVIEW_HOST API_DIGEST WEB_DIGEST RENDER_DIGEST REGISTRY_USER REGISTRY_TOKEN; do
  [[ -n ${!name:-} ]] || {
    echo "preview-up.sh: $name is not set" >&2
    exit 2
  }
done

namespace=my-home
node_image=kindest/node:v1.36.4@sha256:099e049362a1526b2db71494e1947aae99bd16290d7c895f2b7ea312e3cbfaed
explain() {
  local code=$?
  [[ $code -ne 0 ]] || return 0
  echo "::group::The cluster when it failed"
  kubectl -n "$namespace" get pods,jobs -o wide 2>&1 || true
  kubectl -n "$namespace" get events --sort-by=.lastTimestamp 2>&1 | tail -40 || true
  kubectl -n "$namespace" logs --all-containers --prefix --tail=60 -l app.kubernetes.io/name=my-home 2>&1 || true
  echo "::endgroup::"
  echo "::error::the preview's cluster did not come up (exit $code): see the group above"
}
trap explain EXIT

started=$(date +%s)
took() { echo "time  preview/$1 $(($(date +%s) - started)) s"; }

kind create cluster --name preview --image "$node_image" --config tools/ci/preview/kind.yaml --wait 120s
kubectl version
took cluster
kubectl create namespace "$namespace"
kubectl -n "$namespace" create secret docker-registry ghcr-read --docker-server=ghcr.io \
  --docker-username="$REGISTRY_USER" --docker-password="$REGISTRY_TOKEN"
kubectl apply -f tools/ci/preview/cluster.yaml
kubectl -n "$namespace" rollout status deployment/postgres --timeout=180s
took postgres

work=$(mktemp -d)
cp -r charts/my-home "$work/chart"
python3 tools/stamp-chart-digests.py "$API_DIGEST" "$WEB_DIGEST" "$RENDER_DIGEST" "$work/chart/values.yaml"
python3 tools/stamp-chart-environment.py staging "$work/chart/values.yaml"
helm package "$work/chart" --version "$PREVIEW_RELEASE" --app-version "$REVISION" --destination "$work"
helm install my-home "$work/my-home-$PREVIEW_RELEASE.tgz" --namespace "$namespace" \
  --set "imagePullSecrets[0].name=ghcr-read" \
  --set "api.publicOrigin.staging=https://$PREVIEW_HOST" \
  --wait --timeout 8m
took chart
kubectl -n "$namespace" get pods
