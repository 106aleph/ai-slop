#!/usr/bin/env bash
# WebAssembly を作って、確かめて、別の道具でもフォントを読んで、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
mkdir -p _build
npx asc assembly/index.ts -O3 --runtime minimal -o _build/font.wasm
node --test test.mjs
node slopji.mjs samples/mihon.json _build/mihon.ttf みほん
# 全部の表を読んで、書き出せるか
if command -v ttx > /dev/null; then ttx -q -f -o _build/mihon.ttx _build/mihon.ttf; fi
node page/build.mjs
