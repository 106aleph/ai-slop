#!/usr/bin/env bash
# 組み立てて、テストして、本当に使ってみる
set -euo pipefail
cd "$(dirname "$0")"
cargo test --quiet --release
cargo build --quiet --release
zip=$PWD/target/release/slopzip

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat src/*.rs README.md > "$tmp/all.txt"
cp "$tmp/all.txt" "$tmp/before"
"$zip" -9 "$tmp/all.txt"
test ! -e "$tmp/all.txt"
# 縮めたものを本物の gzip に調べてもらい、自分で元に戻す
gzip -t "$tmp/all.txt.gz"
"$zip" -l "$tmp/all.txt.gz" | tee "$tmp/list"
grep -q " $(wc -c < "$tmp/before") " "$tmp/list"
"$zip" -d "$tmp/all.txt.gz"
cmp "$tmp/all.txt" "$tmp/before"
# tar とも、パイプでつながる
tar -cf - src | "$zip" | tar -tzf - | grep -q src/deflate.rs
# 上書きしそうなら断る
touch "$tmp/all.txt.gz"
if "$zip" "$tmp/all.txt" 2> /dev/null; then echo "断らずに上書きした"; exit 1; fi
# .zip にまとめて、Python と互いに開ける
mkdir -p "$tmp/荷物/空" "$tmp/荷物/道具"
cp src/*.rs "$tmp/荷物"
printf '#!/bin/sh\necho たぶん動く\n' > "$tmp/荷物/道具/動かす.sh"
chmod +x "$tmp/荷物/道具/動かす.sh"
ln -s /etc/passwd "$tmp/荷物/外"
(
  cd "$tmp"
  "$zip" -z まとめ.zip 荷物 2> said
  grep -q "荷物/外 は" said
  rm 荷物/外
  "$zip" -l まとめ.zip | tail -3
  python3 -m zipfile -e まとめ.zip 別の人 && diff -r 荷物 別の人/荷物
  "$zip" -d まとめ.zip && diff -r 荷物 まとめ/荷物
  test "$(まとめ/荷物/道具/動かす.sh)" = たぶん動く
  test ! まとめ/荷物/deflate.rs -nt 荷物/deflate.rs
  if "$zip" -d まとめ.zip 2> /dev/null; then echo "断らずに上書きした"; exit 1; fi
  python3 -m zipfile -c 向こう.zip 荷物 && "$zip" -d 向こう.zip && diff -r 荷物 向こう/荷物
  # 前のフォルダに置かれたリンクをたどって、外に書かない
  rm -r まとめ/荷物 && mkdir 外 && ln -s ../外 まとめ/荷物
  if "$zip" -d -f まとめ.zip 2> /dev/null; then echo "リンクをたどった"; exit 1; fi
  test -z "$(ls 外)"
)
echo "本物の gzip と、行きも帰りも合いました"
