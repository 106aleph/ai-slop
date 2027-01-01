#!/usr/bin/env bash
# Faust から音を作って、調べて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
node tools.mjs
node --test test.mjs
node page/build.mjs
node slopdrum.mjs songs/matsuri.txt _build/matsuri.wav
