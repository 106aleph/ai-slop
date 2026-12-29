#!/usr/bin/env bash
# 不要なスロップスクリプト。
set -euo pipefail

slop="スロップ"
for i in $(seq 1 3); do
  printf '%s回目の%s\n' "$i" "$slop"
done

if [ -t 1 ]; then
  printf '\n（このスクリプトに実用性はありません）\n'
fi
