#!/usr/bin/env bash
# 組み立てて、テストして、本当に使ってみる
set -euo pipefail
cd "$(dirname "$0")"
test -z "$(gofmt -l .)" || { gofmt -d .; exit 1; }
go vet ./...
go test ./...

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
go build -o "$tmp/slopgit" .
cd "$tmp"
export GIT_AUTHOR_NAME=slop GIT_AUTHOR_EMAIL=slop@example.com
mkdir work && cd work
../slopgit init
echo "たぶん動く" > README.md
../slopgit add .
../slopgit commit -m "最初のスロップ"
echo "動いた" >> README.md
../slopgit diff
../slopgit add README.md && ../slopgit commit -m "動いた"
../slopgit log
# 本物の git で、壊れていないか見てもらう
git fsck --strict
test "$(git log --format=%s | wc -l)" = 2

# 枝を分けて、まとめる。本物の git が詰め込んだあとも、続けられる
../slopgit checkout -b eda
echo "枝" > eda.txt
../slopgit add . && ../slopgit commit -m "枝の分"
../slopgit checkout main
echo "本家" > honke.txt
../slopgit add . && ../slopgit commit -m "本家の分"
git gc -q
../slopgit merge eda
../slopgit log --oneline
git fsck --strict
test -z "$(git status --porcelain)"
