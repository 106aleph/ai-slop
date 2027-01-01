#!/usr/bin/env bash
# FORTRAN から WebAssembly を作って、確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
bash build.sh
node --test test.mjs
node page/build.mjs
