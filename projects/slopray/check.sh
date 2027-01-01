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
./build/slopray scenes/wa.slop build/wa.png -w 90 -h 60 -s 8 --smooth --spin 5
./build/slopray --slop 7 > build/any.slop
./build/slopray build/any.slop build/any.png -w 90 -h 60 -s 2
python3 - build/slop.png 240 160 1 build/wa.png 90 60 5 build/any.png 90 60 1 <<'PY'
import struct
import sys
import zlib

for path, wide, high, count in zip(sys.argv[1::4], *(map(int, sys.argv[i::4]) for i in (2, 3, 4))):
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    at, frames, order = 8, [], []
    while at < len(data):
        size, = struct.unpack(">I", data[at:at + 4])
        kind, chunk = data[at + 4:at + 8], data[at + 8:at + 8 + size]
        assert struct.unpack(">I", data[at + 8 + size:at + 12 + size])[0] == zlib.crc32(kind + chunk)
        if kind in (b"fcTL", b"fdAT"):
            order.append(struct.unpack(">I", chunk[:4])[0])
        if kind == b"acTL":
            assert struct.unpack(">II", chunk) == (count, 0)
        if kind in (b"IDAT", b"fdAT"):
            frames.append(zlib.decompress(chunk[4:] if kind == b"fdAT" else chunk))
        at += 12 + size
    assert len(frames) == count == len(set(frames)) and order == list(range(len(order)))
    assert all(len(frame) == high * (wide * 3 + 1) for frame in frames)
    print(f"{path} は壊れていません（{count} コマ）")
PY
