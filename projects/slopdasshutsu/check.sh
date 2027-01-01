#!/usr/bin/env bash
# 1 枚の画面にまとめて、しかけがつながっているかを確かめる
set -euo pipefail
cd "$(dirname "$0")"
node page/build.mjs
node --test test.mjs
