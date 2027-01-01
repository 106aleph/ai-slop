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
for game in yoke kabe hebi; do
  ./slop8 asm "games/$game.asm" "build/$game.ch8"
  ./slop8 dis "build/$game.ch8" > "build/$game-2.asm"
  ./slop8 asm "build/$game-2.asm" "build/$game-2.ch8"
  cmp "build/$game.ch8" "build/$game-2.ch8"
done
# 何もしないでいると、そのうちスロップに当たって、よけた数が出る
./slop8 shot games/yoke.asm 3000 > build/yoke.txt
grep '#' build/yoke.txt
# 動く GIF にして、読めるか
./slop8 gif games/hebi.asm 200 build/hebi.gif
python3 - <<'PY'
data = open('build/hebi.gif', 'rb').read()
assert data[:6] == b'GIF89a' and data[-1:] == b';' and data.count(b'!\xf9\x04') > 10 and len(data) < 200_000, len(data)
PY
./slop8 trace games/hello.asm 3 | grep -q 'ld v1, 10 .* v1=10'
# 本当に端末で遊んでみる（右に動いて、なかったことにして、止めて、Esc で終わる）
python3 play.py
