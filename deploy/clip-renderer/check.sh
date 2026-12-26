#!/usr/bin/env bash
# Vérifie une image sans charger la configuration ni les volumes de la production.
set -euo pipefail
cd "$(dirname "$0")"
image="${1:?Indiquer une image Docker}"
test -f check.js && test -f logo-96.png
bridge=$(mktemp -d)
name="sxm-check-${bridge##*.}"
cleanup() {
  docker stop -t 5 "$name" >/dev/null 2>&1 || true
  if [[ -S "$bridge/worker.sock" ]]; then unlink "$bridge/worker.sock"; fi
  rmdir "$bridge" || true
}
trap cleanup EXIT
common=(--network none --user "$(id -u):$(id -g)" -e CLIP_BRIDGE_DIR=/app/clip-bridge --mount "type=bind,src=$bridge,dst=/app/clip-bridge")
docker run -d --rm --init --name "$name" "${common[@]}" --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --security-opt "seccomp=$PWD/seccomp.json" \
  --cpus=1.5 --memory=768m --memory-swap=1g --pids-limit=192 --tmpfs /tmp:size=192m,mode=1777 \
  "$image" bun /app/.clip-renderer/worker.js >/dev/null
for _ in {1..20}; do [[ -S "$bridge/worker.sock" ]] && break; sleep 1; done
docker logs "$name"
docker run --rm "${common[@]}" --memory=512m --memory-swap=1g --cpus=1 --workdir /app \
  --mount "type=bind,src=$PWD/check.js,dst=/app/check.js,readonly" \
  --mount "type=bind,src=$PWD/logo-96.png,dst=/app/modules/clip-studio/branding/logo-96.png,readonly" \
  "$image" bun check.js || { docker logs "$name"; exit 1; }
docker exec "$name" cat /sys/fs/cgroup/memory.peak
