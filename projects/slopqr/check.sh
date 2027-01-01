#!/usr/bin/env bash
# ReScript を JavaScript にして、確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
npx rescript build
node --test test.mjs
node page/build.mjs
node slopqr.mjs 'いかがでしたか' M
