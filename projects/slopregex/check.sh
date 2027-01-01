#!/usr/bin/env bash
# 組み立てて、テストして、本当に探してみる
set -euo pipefail
cd "$(dirname "$0")"
rm -rf _build
mkdir _build
cp src/*.ml _build
cd _build
ocamlopt -O3 -w +a-4-9-40..42-44-45-70 -warn-error +a syntax.ml automaton.ml test.ml -o test 2> >(grep -v 'options -O3 is only relevant' >&2)
./test
ocamlopt -O3 syntax.ml automaton.ml main.ml -o slopregex 2> >(grep -v 'options -O3 is only relevant' >&2)
cd ..
run=_build/slopregex
printf '念のため、確認します。\nたぶん大丈夫です。\n以上です。\n' > _build/memo.txt
$run -n '念のため|たぶん' _build/memo.txt
test "$($run -r '' '念のため、|たぶん' _build/memo.txt | head -1)" = '確認します。'
test "$($run -c 'です。$' < _build/memo.txt)" = 2
if $run 'ない言葉' _build/memo.txt; then echo "ないものを見つけた"; exit 1; fi
# 本物の grep と同じ答えになるか（自分のソースで）
for pattern in 'let rec [a-z_]+' '^ +\|' '[0-9]{2,}' '(fun|match) .*->' 'in$' '[A-Z][a-z]+\.[a-z]+'; do
  diff <($run "$pattern" src/*.ml) <(LC_ALL=C.UTF-8 grep -E "$pattern" src/*.ml) > /dev/null || { echo "grep と違う: $pattern"; exit 1; }
  diff <($run -o "$pattern" src/main.ml) <(LC_ALL=C.UTF-8 grep -oE "$pattern" src/main.ml) > /dev/null || { echo "grep -o と違う: $pattern"; exit 1; }
done
for n in 1 2 5; do
  diff <($run -n -C $n 'Queue' src/main.ml src/syntax.ml) <(LC_ALL=C.UTF-8 grep -n -C $n 'Queue' src/main.ml src/syntax.ml) || { echo "grep -C $n と違う"; exit 1; }
done
$run --dot '(a|b)*abb' | head -5
echo "本物の grep と、同じ答えになりました"
