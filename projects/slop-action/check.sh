#!/usr/bin/env bash
# テストして、action.yml に書いたものと、読んでいるものが同じか確かめる
set -euo pipefail
cd "$(dirname "$0")"
for file in src/*.mjs; do node --check "$file"; done
npm test --silent
written=$(sed -n '/^inputs:/,/^outputs:/p' action.yml | grep -oE '^  [a-z-]+:' | tr -d ' :' | sort)
read_=$(grep -ohE "input\('[a-z-]+'\)" src/main.mjs | sed -E "s/input\('(.*)'\)/\1/" | sort -u)
diff <(echo "$written") <(echo "$read_")
test -f "$(sed -n 's/^  main: //p' action.yml)"
