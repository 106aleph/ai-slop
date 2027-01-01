#!/usr/bin/env bash
# 決まりを確かめて、端末版と WebAssembly を作り、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
ldc2 -O2 -enable-asserts -boundscheck=on -unittest -main=false -od=_build -of=_build/test src/yuki.d src/test.d
_build/test
ldc2 -O2 -od=_build -of=_build/slopyuki src/main.d src/yuki.d
_build/slopyuki -15 90 | tail -n 1
ldc2 -mtriple=wasm32-unknown-unknown-wasm -mattr=+bulk-memory -betterC -O2 -release -boundscheck=off -fvisibility=hidden -L--no-entry -od=_build/wasm -of=_build/yuki.wasm src/yuki.d
node page/build.mjs
