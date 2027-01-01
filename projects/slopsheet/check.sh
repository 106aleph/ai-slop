#!/usr/bin/env bash
# 型を確かめ、テストして、1 枚の HTML にする
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund --silent
npm run --silent check
npm test --silent
npm run --silent build
wc -c dist/index.html
grep -q slopsheet dist/index.html
