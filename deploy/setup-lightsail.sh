#!/usr/bin/env bash
# Lightsail（Ubuntu 22.04／24.04）の最初の準備。リポジトリを置いたフォルダで実行します。
#   sudo bash deploy/setup-lightsail.sh
# 1回目は .env を作って止まります。中身を入れてから、もう一度実行してください。
set -euo pipefail
cd "$(dirname "$0")/.."
APP_DIR="$(pwd)"
[ "$(id -u)" -eq 0 ] || { echo "sudo を付けて実行してください。"; exit 1; }

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  apt-get install -y docker.io docker-compose-v2
fi
systemctl enable --now docker

# 2. スワップ（メモリが小さいプランでもビルドできるように 2GB）
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 3. 設定ファイル
if [ ! -f .env ]; then
  cp .env.example .env
  sed -i 's/^SHOW_LOGIN_CODE=.*/SHOW_LOGIN_CODE=0/; s/^AI_MOCK=.*/AI_MOCK=0/' .env
  chmod 600 .env
  echo ".env を作りました。DOMAIN・APP_URL・OPERATOR_EMAIL・ANTHROPIC_API_KEY・SMTP_URL などを入れてから、もう一度実行してください。"
  exit 0
fi
grep -qE '^DOMAIN=.+' .env || { echo ".env に DOMAIN（例：karte.example.com）を入れてください。"; exit 1; }
grep -qE '^OPERATOR_EMAIL=.+' .env || { echo ".env に OPERATOR_EMAIL（自分のメールアドレス）を入れてください。"; exit 1; }
if grep -qE '^SHOW_LOGIN_CODE=1' .env; then echo "SHOW_LOGIN_CODE=1 のままです。外から開けるサーバーでは 0 にしてください。"; exit 1; fi

# 4. データの置き場所（コンテナの中の node ユーザー＝uid 1000 が書けるように）
mkdir -p data/backups
chown -R 1000:1000 data

# 5. 見張り役とバックアップの送り先（サーバーの時計は UTC です）
cat > /etc/cron.d/salon-karte <<CRON
# アプリが応答しなくなったら立ち上げ直す（2分ごとに確認、3回続けてだめなら再起動）
*/2 * * * * root ${APP_DIR}/deploy/watchdog.sh >> /var/log/salon-watchdog.log 2>&1
# 毎日のバックアップを S3（Lightsail のバケット）にも送る（BACKUP_S3_URI があるときだけ）
40 * * * * root ${APP_DIR}/deploy/backup-sync.sh >> /var/log/salon-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/salon-karte
chmod +x deploy/*.sh

# 6. 起動
docker compose up -d --build
echo ""
echo "起動しました。https://$(grep -E '^DOMAIN=' .env | cut -d= -f2-) を開いて、OPERATOR_EMAIL のアドレスでログインしてください。"
echo "Lightsail の「ネットワーキング」で HTTPS（443）を開けるのを忘れずに。"
