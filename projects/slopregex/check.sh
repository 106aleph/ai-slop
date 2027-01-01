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
ocamlopt -O3 -I +unix unix.cmxa syntax.ml automaton.ml main.ml -o slopregex 2> >(grep -v 'options -O3 is only relevant' >&2)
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
# ( ) の拾い方は、本物の sed と
for pair in '([a-z]+)_([a-z]+) => \2-\1' '(let|and) (rec )?([a-z]+) => <\3\2>' '"([^"]*)" => \1' '([a-z]*)([a-z_]*) => \1.\2'; do
  from=${pair% => *}; to=${pair#* => }
  diff <($run -r "${to//\\/$}" "$from" src/main.ml) <(LC_ALL=C.UTF-8 grep -E "$from" src/main.ml | LC_ALL=C.UTF-8 sed -E "s/$from/$to/g") > /dev/null || { echo "sed と違う: $pair"; exit 1; }
done
mkdir -p _build/tree/.hidden _build/tree/a
echo たぶん | tee _build/tree/.hidden/x _build/tree/a/y > _build/tree/z
printf 'たぶん\0' > _build/tree/binary
ln -s .. _build/tree/loop
test "$($run -lR たぶん _build/tree)" = "$(printf '_build/tree/a/y\n_build/tree/z')"
test "$($run --color 'a+' <<< baab)" = "$(printf 'b\033[1;31maa\033[0mb')"
$run --same '(a|b)*' '(a*b*)*'
if $run --same '\d{4}-\d{2}' '\d+-\d+'; then echo "ちがうものを同じと言った"; exit 1; fi
$run --example '(念のため|たぶん)、(確認|大丈夫)(します|でした)。'
$run --dot '(a|b)*abb' > _build/abb.dot
grep -q doublecircle _build/abb.dot
echo "本物の grep と、同じ答えになりました"
