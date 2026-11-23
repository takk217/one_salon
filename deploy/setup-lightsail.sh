#!/usr/bin/env bash
# 前の名前で呼ばれたとき用。中身は deploy/setup-server.sh です。
exec bash "$(dirname "$0")/setup-server.sh" "$@"
