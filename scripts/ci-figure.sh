#!/usr/bin/env bash
# CI の図（docs/ci.svg）を docs/ci.dot から作り直す。Graphviz と Noto Sans CJK JP がいる。
set -euo pipefail
cd "$(dirname "$0")/.."

fonts='-apple-system, BlinkMacSystemFont, Segoe UI, Hiragino Sans, Noto Sans JP, Noto Sans CJK JP, sans-serif'
title='<title>CI の処理フロー（全部）</title>'

# desc は Graphviz にない書き方なので、名前の下の小さい字に直す
perl -CSD -pe '
  s{label="([^"]*)", desc="([^"]*)"}{
    my ($name, $desc) = ($1, $2);
    s/&/&amp;/g, s/</&lt;/g, s/>/&gt;/g, s/\\n/<BR\/>/g for $name, $desc;
    "label=<<B>$name</B><BR/><FONT POINT-SIZE=\"11\" COLOR=\"#d0d7de\">$desc</FONT>>"
  }ge' docs/ci.dot | dot -Tsvg |
  sed -e 's/&#45;/-/g' \
    -e "s/font-family=\"[^\"]*\"/font-family=\"$fonts\"/g" \
    -e 's/^<svg width="\([0-9]*\)pt" height="\([0-9]*\)pt"/<svg width="\1" height="\2"/' \
    -e "s|^\(<g id=\"graph0\"\)|$title\n\1|" > docs/ci.svg
