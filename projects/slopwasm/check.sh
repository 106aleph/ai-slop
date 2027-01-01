#!/usr/bin/env bash
# 組み立てて、できた WebAssembly を本当に動かす
set -euo pipefail
cd "$(dirname "$0")"
export LC_ALL=C.UTF-8
mkdir -p _build
ghc -O1 -Wall -Wno-name-shadowing -Wno-x-partial -Wno-unrecognised-warning-flags -Werror -isrc -outputdir _build/obj -o _build/slopwasm src/Main.hs
node --test test.mjs
_build/slopwasm examples/mandelbrot.slop _build/mandelbrot.wasm
node run.mjs _build/mandelbrot.wasm
_build/slopwasm examples/dengon.slop _build/dengon.wasm
node run.mjs _build/dengon.wasm
