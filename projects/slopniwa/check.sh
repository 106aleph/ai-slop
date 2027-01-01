#!/usr/bin/env bash
# SQL のきまりを確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
npm ci --silent --no-audit --no-fund
node --test test.mjs
node page/build.mjs
