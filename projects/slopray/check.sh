#!/usr/bin/env bash
# 組み立てて、テストして、本当に描いてみる
set -euo pipefail
cd "$(dirname "$0")"
cmake -S . -B build > /dev/null
cmake --build build -j > /dev/null
./build/slopray_test
./build/slopray scenes/slop.slop build/slop.png -w 240 -h 160 -s 32
# 端末の中に描く。1 行が 2 段ぶん
./build/slopray scenes/slop.slop --show -w 40 -h 21 -s 4 > build/show.txt
test "$(wc -l < build/show.txt)" = 11
test "$(grep -o '▀' build/show.txt | wc -l)" = 440
# 書いた PNG を、別の人（Python の zlib）に開いてもらう
python3 - build/slop.png <<'PY'
import struct
import sys
import zlib

data = open(sys.argv[1], "rb").read()
assert data[:8] == b"\x89PNG\r\n\x1a\n"
at, body = 8, b""
while at < len(data):
    size, = struct.unpack(">I", data[at:at + 4])
    kind, chunk = data[at + 4:at + 8], data[at + 8:at + 8 + size]
    assert struct.unpack(">I", data[at + 8 + size:at + 12 + size])[0] == zlib.crc32(kind + chunk)
    if kind == b"IDAT":
        body += chunk
    at += 12 + size
pixels = zlib.decompress(body)
assert len(pixels) == 160 * (240 * 3 + 1)
print(f"PNG は壊れていません（{len(pixels)} バイトが {len(body)} バイト）")
PY
