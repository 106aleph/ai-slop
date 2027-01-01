#!/usr/bin/env bash
# 自分のページを持っている部屋を組み立てて、docs/annex/ に置く。projects/ の中身を変えたら動かす。
# 使い方: bash page.sh slopshogi
set -euo pipefail
cd "$(dirname "$0")/../../../.."
for name in "$@"; do
  bash "projects/$name/check.sh" > /dev/null
  cp "projects/$name/dist/index.html" "docs/annex/$name.html"
done
