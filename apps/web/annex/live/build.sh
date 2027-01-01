#!/usr/bin/env bash
# 別館の、ページの中で動くものを作り直す。できたものはコミットしてある。projects/ の中身を変えたときだけ動かす。
# いるもの: Emscripten、GHC、Node.js
set -euo pipefail
cd "$(dirname "$0")"
p=$PWD/../../../../projects
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# shellcheck disable=SC2054  # Emscripten の一覧は、コンマで区切る
flags=(-O3 -Wno-unused-command-line-argument -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker -sALLOW_MEMORY_GROWTH=1 -sTOTAL_STACK=1048576 '-sEXPORTED_RUNTIME_METHODS=ccall,UTF8ToString,HEAPU8,HEAPF32')
emcc "${flags[@]}" -std=c11 -D_DEFAULT_SOURCE -sFILESYSTEM=0 live.c "$p"/slop8/src/{asm,cpu}.c "$p"/slopsynth/src/{mml,synth,midi}.c -o "$work/c.mjs"
em++ "${flags[@]}" -std=c++20 -fexceptions -include one.hpp --embed-file "$p/slopray/scenes/pyramid.obj@/scenes/pyramid.obj" ray.cpp "$p"/slopray/src/{bvh,render,scene}.cpp -o "$work/ray.mjs"
cp "$work"/{c,ray}.mjs .
bash "$p/slopwasm/check.sh" > /dev/null
for one in queens primes mandelbrot life; do "$p/slopwasm/_build/slopwasm" "$p/slopwasm/examples/$one.slop" "$work/$one.wasm"; done
node - "$work" > programs.json <<'JS'
const fs = require('node:fs');
console.log(JSON.stringify(Object.fromEntries(['queens', 'primes', 'mandelbrot', 'life'].map((one) => [one, fs.readFileSync(`${process.argv[2]}/${one}.wasm`).toString('base64')])), null, 1));
JS
bash "$p/slopsheet/check.sh" > /dev/null
mkdir -p ../../../../docs/annex
cp "$p/slopsheet/dist/index.html" ../../../../docs/annex/slopsheet.html
ls -l . ../../../../docs/annex
