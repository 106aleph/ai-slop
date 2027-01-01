#!/usr/bin/env bash
# 組み立てて、テストして、本当にゲームを動かしてみる
set -euo pipefail
cd "$(dirname "$0")"
make -s clean
make -s test CFLAGS="-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all"
make -s clean
make -s slop8
./slop8 shot games/hello.asm 10 | tee build/hello.txt
grep -q '#######' build/hello.txt
# 機械語にして、戻して、もう一度機械語にする。同じになるはず
./slop8 asm games/yoke.asm build/yoke.ch8
./slop8 dis build/yoke.ch8 > build/yoke2.asm
./slop8 asm build/yoke2.asm build/yoke2.ch8
cmp build/yoke.ch8 build/yoke2.ch8
# 何もしないでいると、そのうちスロップに当たって、よけた数が出る
./slop8 shot games/yoke.asm 3000 > build/yoke.txt
grep '#' build/yoke.txt
# 本当に端末で遊んでみる（右に動いて、Esc で終わる）
python3 play.py
