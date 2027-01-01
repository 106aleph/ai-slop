#!/usr/bin/env bash
# CoffeeScript を JavaScript にして、確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
npx coffee -c -b -o _build src/
node --test test.mjs
node slopsuiri.mjs 4
node page/build.mjs
