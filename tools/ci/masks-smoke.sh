#!/usr/bin/env bash
set -euo pipefail

image=$1
name=masks-smoke
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
trap 'docker rm -f "$name" > /dev/null 2>&1 || true' EXIT

docker run -d --name "$name" --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --cpus 2 --memory 1536m --memory-swap 1536m "$image" > /dev/null

healthy() {
  docker exec "$name" node -e \
    "fetch('http://127.0.0.1:3200/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
}
for _ in $(seq 60); do
  healthy && break
  sleep 1
done
healthy || { docker logs "$name"; exit 1; }

memory() {
  docker exec "$name" awk -v key="$1:" '$1 == key {printf "%d MB", $2 / 1000}' /proc/1/status
}

rest=$(memory VmRSS)
answered=$(docker exec -i "$name" node --input-type=module - < apps/masks/smoke.mjs) ||
  { docker logs "$name"; exit 1; }
size=$(docker image inspect "$image" --format '{{.Size}}' | awk '{printf "%d MB", $1 / 1e6}')

{
  printf '### The masks service in the image smoke\n\n'
  printf '| Image | Memory at rest | Memory after the crops | Peak | A crop on 2 CPUs |\n'
  printf '| --- | --- | --- | --- | --- |\n'
  printf '| %s | %s | %s | %s | %s |\n' "$size" "$rest" "$(memory VmRSS)" "$(memory VmHWM)" "$answered"
} | tee -a "$summary"

log=$(docker logs "$name" 2>&1)
printf '%s\n' "$log"
test "$(wc -l <<< "$log")" -eq 2
test -z "$(docker diff "$name")"
