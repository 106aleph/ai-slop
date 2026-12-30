#!/usr/bin/env bash
# CI の図（docs/ci.svg）を docs/ci.dot から作り直す。Graphviz と Noto Sans CJK JP がいる。
set -euo pipefail
cd "$(dirname "$0")/.."

fonts='-apple-system, BlinkMacSystemFont, Segoe UI, Hiragino Sans, Noto Sans JP, Noto Sans CJK JP, sans-serif'
title='<title>CI の処理フロー（全部）</title>'

dot -Tsvg docs/ci.dot |
  sed -e 's/&#45;/-/g' \
    -e "s/font-family=\"[^\"]*\"/font-family=\"$fonts\"/g" \
    -e 's/^<svg width="\([0-9]*\)pt" height="\([0-9]*\)pt"/<svg width="\1" height="\2"/' \
    -e "s|^\(<g id=\"graph0\"\)|$title\n\1|" > docs/ci.svg
