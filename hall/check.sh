#!/usr/bin/env bash
# 館内のコンテナを立てて、Service Worker が覚えるページと、麻雀の部品が全部届くか確かめる。
# 使い方: bash hall/check.sh イメージの名前
set -euo pipefail
cd "$(dirname "$0")/.."
id=$(docker run -d --rm -p 127.0.0.1::80 "$1")
trap 'docker stop "$id" > /dev/null' EXIT
at=http://$(docker port "$id" 80/tcp | head -1)
for _ in $(seq 50); do curl -fs -o /dev/null "$at/" && break; sleep 0.2; done
count=0
for file in '' licenses/ LICENSE $(git ls-files docs | sed -n 's#^docs/##p' | grep -E '^[^/]+\.(html|js|svg|png|webmanifest|zip)$|^(annex|band|miai)/'); do
  curl -fsS -o /dev/null "$at/$file" || { echo "届きません: $file"; exit 1; }
  count=$((count + 1))
done
curl -fsSI "$at/miai/mikiri.wasm" | grep -qi 'content-type: application/wasm'
echo "$count 個とも届きました"
