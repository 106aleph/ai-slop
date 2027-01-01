#!/usr/bin/env bash
# GLSL を確かめて、画面にまとめて、本当のブラウザーの中で水を動かす
set -euo pipefail
cd "$(dirname "$0")"
glslangValidator src/*.vert src/*.frag
node page/build.mjs
chrome=${CHROME:-$(command -v google-chrome || command -v chromium)}
"$chrome" --headless --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --virtual-time-budget=60000 --dump-dom "file://$PWD/dist/test.html" 2> /dev/null | sed -n '/^.*<body/,$p' | sed 's/<[^>]*>//g' | grep . | tee dist/test.txt
grep -q '^終わり' dist/test.txt && ! grep -q '^だめ' dist/test.txt
