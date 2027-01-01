#!/usr/bin/env bash
# 組み立てて、テストして、本当に 1 局指す
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
if ! python3 -c 'import ziglang' 2> /dev/null; then
  [ -d _build/venv ] || python3 -m venv _build/venv
  _build/venv/bin/pip install -q -r requirements.txt
  PATH=$PWD/_build/venv/bin:$PATH
fi
zig() { python3 -m ziglang "$@"; }
zig fmt --check src
# 別々のものなので、同時に進める。どれかが落ちたら、そこで止まる
jobs=()
zig test src/search.zig -O ReleaseSafe & jobs+=($!)
zig test src/tsume.zig -O ReleaseSafe & jobs+=($!)
zig test src/game.zig -O ReleaseSafe & jobs+=($!)
zig build-exe src/main.zig -O ReleaseFast -lc -fstrip -femit-bin=_build/slopshogi & jobs+=($!)
zig build-exe src/wasm.zig -target wasm32-freestanding -O ReleaseFast -fno-entry -rdynamic -fstrip -femit-bin=_build/slopshogi.wasm & jobs+=($!)
for job in "${jobs[@]}"; do wait "$job"; done
node page/build.mjs
node --test test.mjs
_build/slopshogi watch 40 | tail -13
