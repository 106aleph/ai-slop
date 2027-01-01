#!/usr/bin/env bash
# 本物の Lua で模様の文法を見て、全部編んでみて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
if command -v luac5.4 > /dev/null; then for one in moyo/*.lua; do luac5.4 -p "$one"; done; fi
node --test test.mjs
node page/build.mjs
