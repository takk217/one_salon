#!/usr/bin/env bash
# GitHub の最新を取り込んで、作り直します（数秒止まります。お店の少ない夜に）。
#   sudo bash deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
touch deploy/.maintenance
docker compose up -d --build
rm -f deploy/.maintenance
docker image prune -f >/dev/null
docker compose ps
