#!/usr/bin/env bash
# テストして、本当にホームページを作ってみる
set -euo pipefail
cd "$(dirname "$0")"
for file in slopssg $(find lib test -name '*.rb'); do ruby -wc "$file" > /dev/null; done
ruby -w test/slopssg_test.rb

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
./slopssg new "$tmp/diary"
./slopssg build "$tmp/diary"
(cd "$tmp/diary/public" && find . -type f | sort)
grep -q '続きませんでした' "$tmp/diary/public/index.html"
# 自分の README も HTML にしてみる
ruby -Ku -Eutf-8 -Ilib -rslopssg -e 'puts Slopssg::Markdown.html(File.read("README.md"))' | grep -q '<h1 id="slopssg">'
# 言葉の設定がない環境でも、日本語の題名で書ける
LC_ALL=C ./slopssg post "$tmp/diary" 今日も書いた
LC_ALL=C ./slopssg build --strict "$tmp/diary"
