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
