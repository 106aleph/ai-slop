#!/usr/bin/env bash
# 必要な行数（0）を、relay/ の全言語で手渡しする。`bash relay/run.sh [数]`
# どの走者も 0 を足すだけなので、最後に出てくる数は最初と同じ。
set -euo pipefail
cd "$(dirname "$0")"

start="${1:-0}"
[[ "$start" =~ ^[0-9]+$ ]] || { echo "エラー: 0 以上の整数を渡してください" >&2; exit 1; }
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
export LC_ALL=C.UTF-8

prepare() { # 走る前に準備（コンパイル）がいる走者
  case "$1" in
    zero.adb) (cd "$out" && gnatmake -q "$OLDPWD/$1" -o ada) ;;
    zero.c) gcc -o "$out/$1" "$1" ;;
    zero.cob) cobc -x -o "$out/$1" "$1" ;;
    zero.cpp) g++ -o "$out/$1" "$1" ;;
    zero.d) ldc2 -of="$out/$1" -od="$out/d" "$1" ;;
    zero.erl) erlc -o "$out" "$1" ;;
    zero.f90) gfortran -o "$out/$1" "$1" ;;
    zero.go) go build -o "$out/$1" "$1" ;;
    zero.hs) ghc -v0 -outputdir "$out/hs" -o "$out/$1" "$1" ;;
    zero.kt) kotlinc "$1" -include-runtime -d "$out/kt.jar" 2> "$out/log" || { cat "$out/log" >&2; return 1; } ;;
    zero.nim) nim c --hints:off --nimcache:"$out/nim" -o:"$out/$1" "$1" ;;
    zero.pas) fpc -v0 -FU"$out" -o"$out/$1" "$1" > "$out/log" || { cat "$out/log" >&2; return 1; } ;;
    zero.rs) rustc -o "$out/$1" "$1" ;;
    zero.s) gcc -o "$out/$1" "$1" ;;
    zero.scala) mkdir "$out/scala" && scalac -d "$out/scala" "$1" ;;
    zero.sml) mlton -output "$out/$1" "$1" ;;
    zero.vala) valac -d "$out" -o "$1" "$1" ;;
  esac
}

run() {
  case "$1" in
    zero.adb) "$out/ada" ;;
    zero.clj) clojure "$1" ;;
    zero.el) emacs -Q --batch --load "./$1" ;;
    zero.erl) erl -noshell -pa "$out" -s zero main ;;
    zero.exs) elixir "$1" ;;
    zero.fth) gforth "$1" ;;
    zero.java) java "$1" ;;
    zero.kt) java -jar "$out/kt.jar" ;;
    zero.lisp) sbcl --script "$1" ;;
    zero.lua) lua5.4 "$1" ;;
    zero.ml) ocaml "$1" ;;
    zero.php) php "$1" ;;
    zero.pike) pike8.0 "$1" ;;
    zero.pl) perl "$1" ;;
    zero.prolog) swipl -q "$1" ;;
    zero.r) Rscript "$1" ;;
    zero.rb) ruby "$1" ;;
    zero.rexx) rexx "./$1" ;;
    zero.rkt) racket "$1" ;;
    zero.scala) scala -cp "$out/scala" Zero ;;
    zero.scm) guile --no-auto-compile -s "$1" ;;
    zero.tcl) tclsh "$1" ;;
    *) "$out/$1" ;;
  esac
}

trim() { # 先頭の 0 を取る。全部 0 なら 0
  local n="${1#"${1%%[!0]*}"}"
  echo "${n:-0}"
}

# 1 人で持てるのは 15 桁まで（それより大きいと、正しく持てない言語がある）。大きい数は切り分けて運ぶ
start="$(trim "$start")"
pieces=()
rest="$start"
while ((${#rest} > 15)); do
  pieces=("${rest: -15}" "${pieces[@]}")
  rest="${rest::-15}"
done
pieces=("$rest" "${pieces[@]}")

runners=(zero.*)
echo "スタート: $start（${#start} 桁を ${#pieces[@]} 個に分けて運びます）"
for runner in "${runners[@]}"; do
  prepare "$runner"
  carried=""
  for i in "${!pieces[@]}"; do
    baton="$(trim "${pieces[i]}")"
    received="$(run "$runner" <<< "$baton")"
    if [ "$received" != "$baton" ]; then
      echo "エラー: $runner が $baton を $received にして渡しました" >&2
      exit 1
    fi
    # 途中の 0 を落とさないように、桁をそろえてつなぎ直す
    if ((i > 0)); then
      received="$(printf '%015s' "$received" | tr ' ' 0)"
    fi
    pieces[i]="$received"
    carried+="$received"
  done
  echo "  $runner: $carried"
done
[ "$carried" = "$start" ] || { echo "エラー: $start が $carried になりました" >&2; exit 1; }
echo "ゴール: $carried（${#runners[@]} 言語で運びました。変化はありません）"
