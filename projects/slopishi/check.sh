#!/usr/bin/env bash
# 証明を確かめて、JavaScript にして、別のやり方とくらべて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
export LANG=C.UTF-8
npm ci --silent --no-audit --no-fund
mkdir -p _build
# 証明にまちがいがあると、ここで止まる
agda --js --js-optimize --compile-dir=_build Ishi.agda > /dev/null
# Agda が作るのは CommonJS
echo '{ "type": "commonjs" }' > _build/package.json
# まちがった証明では、本当に止まるか
mkdir -p _build/wrong
sed 's/^module Ishi/module Wrong/; s/^i + i = o$/i + i = i/' Ishi.agda > _build/wrong/Wrong.agda
if said=$(agda -i _build/wrong _build/wrong/Wrong.agda 2>&1); then echo 'まちがった証明が通ってしまった' >&2; exit 1; fi
grep -q 'i != o of type Bit' <<< "$said" || { echo "$said" >&2; exit 1; }
node page/build.mjs
node --test test.mjs
