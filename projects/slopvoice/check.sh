#!/usr/bin/env bash
# 読み方と声を確かめて、端末版と、1 枚の画面を作る
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
nim c --hints:off -d:release --nimcache:_build/test -o:_build/test.bin -r src/test.nim
nim c --hints:off -d:release --nimcache:_build/c -o:_build/slopvoice src/slopvoice.nim
nim js --hints:off -d:release -d:danger --nimcache:_build/js -o:_build/gamen.js src/gamen.nim
node page/build.mjs
_build/slopvoice 'いかがでしたか？' _build/ikaga.wav
