#!/usr/bin/env bash
# 見張り役。アプリが3回続けて応答しなかったら、立ち上げ直します（cron で2分ごと）。
# 自分でメンテナンスするときは、 touch deploy/.maintenance で止められます（終わったら消す）。
cd "$(dirname "$0")/.." || exit 1
[ -f deploy/.maintenance ] && exit 0
STATE=/var/tmp/salon-watchdog.count
if curl -fsS --max-time 10 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
  echo 0 > "$STATE"
  exit 0
fi
n=$(( $(cat "$STATE" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$STATE"
echo "$(date '+%F %T') 応答なし（${n}回目）"
if [ "$n" -ge 3 ]; then
  echo "$(date '+%F %T') アプリを立ち上げ直します"
  docker compose restart app || docker compose up -d app
  echo 0 > "$STATE"
fi
