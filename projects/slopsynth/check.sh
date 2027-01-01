#!/usr/bin/env bash
# 組み立てて、テストして、本当に曲を作ってみる
set -euo pipefail
cd "$(dirname "$0")"
make -s clean
# メモリーの使い方の間違いも見張りながらテストする
make -s test CFLAGS="-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all"
make -s clean
make -s slopsynth
mkdir -p build
./slopsynth songs/slop.mml build/slop.wav
# 曲を絵にする。てきとうな曲も、音、MIDI、絵にして、MIDI からまた音にする
./slopsynth songs/slop.mml build/slop.svg
cmp build/slop.svg songs/slop.svg
./slopsynth --slop 7 > build/any.mml
for to in wav mid svg; do ./slopsynth build/any.mml "build/any.$to"; done
./slopsynth build/any.mid build/again.wav
python3 - build/slop.svg build/any.svg <<'PY'
import sys
import xml.etree.ElementTree as tree

for path in sys.argv[1:]:
    print(path, len(tree.parse(path).getroot()), "個の形")
PY
# ほかのプログラム（Python の wave）で開けるか
python3 - build/slop.wav <<'PY'
import sys
import wave

with wave.open(sys.argv[1]) as sound:
    assert (sound.getnchannels(), sound.getsampwidth(), sound.getframerate()) == (2, 2, 44100)
    data = sound.readframes(sound.getnframes())
    assert len(data) == sound.getnframes() * 4
    print(f"WAV は壊れていません（{sound.getnframes() / 44100:.1f} 秒）")
PY
# MIDI にしたものを、別の読み方で読み直す。音の数と長さが合うか
./slopsynth songs/slop.mml build/slop.mid
python3 - build/slop.mid <<'PY'
import struct
import sys

data = open(sys.argv[1], "rb").read()
kind, size, form, tracks, ticks = struct.unpack(">4sIHHH", data[:14])
assert (kind, size, form, tracks, ticks) == (b"MThd", 6, 0, 1, 480)
name, length = struct.unpack(">4sI", data[14:22])
body = data[22:]
assert name == b"MTrk" and length == len(body), (length, len(body))
at = now = ons = 0
ringing = {}
while at < len(body):
    wait = 0
    while True:
        byte = body[at]
        at += 1
        wait = wait << 7 | byte & 127
        if byte < 128:
            break
    now += wait
    status = body[at]
    if status == 0xFF:
        at += 3 + body[at + 2]
        continue
    step = 2 if status >> 4 == 0xC else 3
    if status >> 4 == 9:
        ons += 1
        ringing[status & 15, body[at + 1]] = ringing.get((status & 15, body[at + 1]), 0) + 1
    elif status >> 4 == 8:
        ringing[status & 15, body[at + 1]] -= 1
    at += step
assert at == len(body) and body.endswith(b"\0\xff\x2f\0")
assert ons > 500 and not any(ringing.values()), (ons, ringing)
assert 28 < now / 960 < 31, now / 960
print(f"MIDI も読めました（音 {ons} 個、{now / 960:.1f} 秒）")
PY
