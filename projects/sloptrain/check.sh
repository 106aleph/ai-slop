#!/usr/bin/env bash
# 乗り継ぎを確かめて、Dart を JavaScript にして、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v dart > /dev/null; then
  [ -x _build/dart-sdk/bin/dart ] || bash get-dart.sh
  PATH="$PWD/_build/dart-sdk/bin:$PATH"
fi
mkdir -p _build
dart --disable-analytics > /dev/null
dart pub get --offline > /dev/null
dart analyze --fatal-infos bin lib test web
dart run test/train_test.dart
dart run bin/sloptrain.dart 手元 いかがでしたか 終電
dart compile js -O2 --no-source-maps -o _build/main.js web/main.dart
node page/build.mjs
