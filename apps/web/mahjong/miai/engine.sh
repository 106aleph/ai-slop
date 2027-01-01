#!/usr/bin/env bash
# 麻雀 AI「Miai」を動かすエンジン Mikiri を、ブラウザー用（WebAssembly）に組み立てて、docs/miai/ に置く。
# Emscripten がいる。エンジンを新しくするときだけ動かす。できたものはコミットしてある。
# Mikiri: https://github.com/nanomena/mikiri（MIT License、Copyright (c) 2026 nanomena）
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../../.."
version=c1d6fb4fe4d76a2f1bffefab60ea44ac331a0d9a
out=$PWD/docs/miai
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git init -q "$work/mikiri"
git -C "$work/mikiri" fetch -q --depth 1 https://github.com/nanomena/mikiri "$version"
git -C "$work/mikiri" checkout -q FETCH_HEAD
cd "$work/mikiri"

# 掛け算を、速いものに差し替える（中身の数値は変わらない）
python3 - "$here/gemm_wasm.inc" <<'PY'
import sys
path = 'src/mikiri/core/gemm.cpp'
text = open(path, encoding='utf-8').read()
start = text.index('#elif defined(__wasm_simd128__)\ninline')
old = text.index('void gemm_nt_f32_bf16_impl(', start)
end = text.index('#elif defined(__aarch64__)', old)
open(path, 'w', encoding='utf-8').write(text[:old] + open(sys.argv[1], encoding='utf-8').read() + '\n' + text[end:])
PY

# 打ち方の一覧（mikiri.json）は、読みに行かずに、中へ埋め込む
printf 'var Module = typeof Module !== "undefined" ? Module : {};\nModule["preRun"] = [function () { FS.writeFile("/mikiri.json", %s); }];\n' \
  "$(python3 -c 'import json, sys; print(json.dumps(sys.stdin.read()))' < mikiri.json)" > "$work/pre.js"
mkdir -p "$out"
em++ -std=c++17 -O3 -msimd128 -fexceptions -fno-rtti -Isrc \
  src/mikiri/core/{model,sha256,gemm,runtime,c_api}.cpp \
  src/mikiri/riichi/{dp_distance,projection,bots,mjai_session,session_cache,session_c_api}.cpp \
  -sFORCE_FILESYSTEM=1 --pre-js "$work/pre.js" -sMODULARIZE=1 -sEXPORT_NAME=Mikiri -sENVIRONMENT=worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sTOTAL_STACK=2097152 \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_mikiri_last_error,_mikiri_model_load_bytes,_mikiri_session_create_v2,_mikiri_session_destroy,_mikiri_session_feed_json \
  -sEXPORTED_RUNTIME_METHODS=UTF8ToString,stringToUTF8,lengthBytesUTF8 \
  -o "$out/mikiri.js"
cp LICENSE "$out/LICENSE-mikiri.txt"
ls -l "$out"
