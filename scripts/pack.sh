#!/usr/bin/env bash
# 別館の道具と本館の部屋を組み立てて、そのまま使える形で 1 つずつ包む。リリースに付けるもの。
# 使い方: bash scripts/pack.sh 置く場所 名前...    例: bash scripts/pack.sh out slopzip rooms
# 実行ファイルは、動かしているマシンの種類のものができる。Java や HTML のものは、どこでも動く。
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$1"
out=$(cd "$1" && pwd)
shift
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=macos ;;
  MINGW* | MSYS*) os=windows ;;
  *) echo "知らないマシンです: $(uname -s)"; exit 1 ;;
esac
case "$(uname -m)" in x86_64) arch=x64 ;; arm64 | aarch64) arch=arm64 ;; *) arch=$(uname -m) ;; esac
exe=
if [ "$os" = windows ]; then exe=.exe; fi

# 道具そのものは MIT。実行ファイルの中に入る、言語の部品の許諾文は licenses/ に置く。見つからなければ、そこで止まる
terms() {
  mkdir -p "$box/licenses"
  for file in "$@"; do cp -RL "$file" "$box/licenses/"; done
}

build() {
  case $name in
    slopgit | slopproxy)
      CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "$box/$name$exe" .
      terms "$(go env GOROOT)/LICENSE" ;;
    slopsql | slopzip | slopedit)
      cargo build --quiet --release --locked
      cp "target/release/$name$exe" "$box/"
      # Rust の置き場所の書き方は、Windows では \ になる
      rust=$(rustc --print sysroot)
      rust=${rust//\\//}
      terms "$rust"/share/doc/rust/COPYRIGHT* "$rust/share/doc/rust/licenses"
      if [ "$name" = slopedit ]; then
        libc=$(cargo metadata --format-version 1 --locked | python3 -c 'import json, os, sys; print(next(os.path.dirname(p["manifest_path"]) for p in json.load(sys.stdin)["packages"] if p["name"] == "libc"))')
        mkdir -p "$box/licenses/libc"
        cp "$libc"/LICENSE* "$box/licenses/libc/"
      fi ;;
    slop8 | slopsynth) make -s clean; make -s "$name"; cp "$name" "$box/" ;;
    slopray) cmake -S . -B build > /dev/null; cmake --build build --target slopray > /dev/null; cp build/slopray "$box/" ;;
    slopregex)
      rm -rf _build; mkdir _build; cp src/*.ml _build
      (cd _build && ocamlopt -I +unix unix.cmxa syntax.ml automaton.ml main.ml -o slopregex)
      cp _build/slopregex "$box/"
      terms /usr/share/doc/ocaml/copyright ;;
    slopwasm)
      mkdir -p _build
      LC_ALL=C.UTF-8 ghc -v0 -O1 -isrc -outputdir _build/obj -o _build/slopwasm src/Main.hs
      cp _build/slopwasm run.mjs "$box/"
      terms /usr/share/doc/ghc/copyright ;;
    slopirc)
      mkdir -p out
      kotlinc src/*.kt -include-runtime -d out/slopirc.jar
      cp out/slopirc.jar "$box/"
      terms "$(dirname "$(dirname "$(realpath "$(command -v kotlinc)")")")/license" ;;
    slopreversi)
      rm -rf out; mkdir out
      javac --release 21 -d out/main src/slopreversi/*.java
      cp -R slopreversi web src "$box/"
      # 起動のときに、src より新しいかを見る
      mkdir "$box/out"; cp -R out/main "$box/out/" ;;
    slopsheet) npm ci --no-audit --no-fund --silent; npm run --silent build; cp dist/index.html "$box/slopsheet.html" ;;
    *) echo "包み方を知りません: $name"; exit 1 ;;
  esac
}

wrap() { tar -czf "$out/$1.tar.gz" -C "$work" "$2"; echo "$1.tar.gz"; }

for name in "$@"; do
  if [ "$name" = rooms ]; then
    (cd "$root/apps" && PACK="$work" node web/takeout.check.ts)
    for room in "$work"/room-*; do wrap "$(basename "$room")" "$(basename "$room")"; done
    continue
  fi
  cd "$root/projects/$name"
  if [ "$name" = slop-vscode ]; then npm ci --no-audit --no-fund --silent; npm run --silent build; cp dist/slop-vscode.vsix "$out/"; echo slop-vscode.vsix; continue; fi
  box=$work/$name
  mkdir "$box"
  build
  cp README.md "$root/LICENSE" "$box/"
  for more in games songs scenes examples slopproxy.json; do if [ -e "$more" ]; then cp -R "$more" "$box/"; fi; done
  case $name in slopirc | slopreversi | slopsheet) wrap "$name" "$name" ;; *) wrap "$name-$os-$arch" "$name" ;; esac
done
