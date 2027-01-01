#!/usr/bin/env bash
# 包んだものを開いて、組み立てる道具に頼らずに、本当に動くか試す。許諾文が入っているかも見る。
# 使い方: bash scripts/pack-check.sh 包んだものの場所
set -euo pipefail
from=$(cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
count=0
for file in "$from"/*.tar.gz; do
  tar -xzf "$file"
  name=$(basename "$file" .tar.gz)
  name=${name%%-linux-*}; name=${name%%-macos-*}; name=${name%%-windows-*}
  test -s "$name/LICENSE"
  test -s "$name/README.md"
  run=./$name
  if [ -e "$name/$name.exe" ]; then run=./$name.exe; fi
  (
    cd "$name"
    case $name in
      slopgit) "$run" init > /dev/null; test -d .git ;;
      slopproxy) "$run" -config slopproxy.json -check ;;
      slopsql) printf 'SELECT 1 + 1;\n' | "$run" test.db | grep -q 2 ;;
      slopzip) cp README.md before; "$run" README.md; "$run" -d README.md.gz; cmp README.md before ;;
      slopedit) test -x "$run" ;;
      slop8) "$run" shot games/hello.asm 10 | grep -q '#######' ;;
      slopsynth) "$run" songs/slop.mml test.wav; test -s test.wav ;;
      slopray) "$run" scenes/slop.slop test.png -w 24 -h 16 -s 2 > /dev/null; test -s test.png ;;
      slopregex) "$run" -n MIT LICENSE | grep -q '^1:' ;;
      slopwasm) "$run" examples/queens.slop test.wasm; test "$(node run.mjs test.wasm はじめ 8)" = 92 ;;
      slopirc) unzip -l slopirc.jar | grep -q 'META-INF/MANIFEST.MF' ;;
      slopreversi) printf 'quit\n' | "$run" play 1 > /dev/null ;;
      slopsheet) grep -q slopsheet slopsheet.html ;;
      room-*) test -s index.html ;;
      *) echo "試し方を知りません: $name"; exit 1 ;;
    esac
  )
  echo "✓ $(basename "$file")"
  count=$((count + 1))
done
echo "$count 個とも動きました"
