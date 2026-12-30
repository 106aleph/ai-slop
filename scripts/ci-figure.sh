#!/usr/bin/env bash
# CI の図（docs/ci.svg）を docs/ci.dot から作り直す。Graphviz と Noto Sans CJK JP がいる。
set -euo pipefail
cd "$(dirname "$0")/.."

fonts='-apple-system, BlinkMacSystemFont, Segoe UI, Hiragino Sans, Noto Sans JP, Noto Sans CJK JP, sans-serif'
# 太い線の上に光を流す（動きを減らす設定では止める）
style='<title>CI の処理フロー（全部）</title><style>.flow path { stroke-dasharray: 10 5; } @keyframes run { to { stroke-dashoffset: -30; } } @media (prefers-reduced-motion: no-preference) { .flow path { animation: run 1s linear infinite; } }</style>'

dot -Tsvg docs/ci.dot |
  sed -e 's/&#45;/-/g' \
    -e "s/font-family=\"[^\"]*\"/font-family=\"$fonts\"/g" \
    -e 's/^<svg width="\([0-9]*\)pt" height="\([0-9]*\)pt"/<svg width="\1" height="\2"/' \
    -e "s|^\(<g id=\"graph0\"\)|$style\n\1|" > docs/ci.svg
