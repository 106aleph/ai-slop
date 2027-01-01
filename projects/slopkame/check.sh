#!/usr/bin/env bash
# WebAssembly を組み立てて、確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
mkdir -p _build
wat2wasm src/kame.wat -o _build/kame.wasm
node --test test.mjs
node slopkame.mjs works/ki.txt _build/ki.svg
node page/build.mjs
