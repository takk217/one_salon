#!/usr/bin/env bash
# 毎日のバックアップ（data/backups）を、サーバーの外（S3 や Lightsail のバケット）にも送ります。
# .env に BACKUP_S3_URI=s3://バケット名/salon-backups を入れます。
# EC2（deploy/aws/cloudformation.yaml）なら、サーバーに付けた権限で送るので、アクセスキーは要りません。
# それ以外のサーバーでは、root で aws configure しておきます。
set -euo pipefail
cd "$(dirname "$0")/.."
URI="$(grep -E '^BACKUP_S3_URI=' .env 2>/dev/null | cut -d= -f2- | tr -d '"' || true)"
if [ -z "$URI" ]; then exit 0; fi
if ! command -v aws >/dev/null 2>&1; then
  echo "$(date '+%F %T') aws コマンドがありません（sudo snap install aws-cli --classic）"
  exit 1
fi
aws s3 sync data/backups "$URI" --exclude "*" --include "salon-*.db" --only-show-errors
echo "$(date '+%F %T') 送りました → $URI"
