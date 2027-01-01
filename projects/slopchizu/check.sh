#!/usr/bin/env bash
# 地図の決まりを確かめて、JavaScript にして、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
haxe -cp src --main Test --interp
haxe -cp src --run Cli 2687
haxe -cp src --main Page -js _build/page.js -D js-es=6 -dce full
node page/build.mjs
