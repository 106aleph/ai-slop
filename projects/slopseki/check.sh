#!/usr/bin/env bash
# PureScript を JavaScript にして、確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
npx purs compile 'src/*.purs' -o _build > /dev/null
node --test test.mjs
node page/build.mjs
