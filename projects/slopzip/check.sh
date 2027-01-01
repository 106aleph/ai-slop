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
echo "本物の gzip と、行きも帰りも合いました"
