#!/usr/bin/env bash
# 不要なスロップスクリプト。
set -euo pipefail

count=3
word="スロップ"

usage() {
  cat <<'EOF'
使い方: slop.sh [-n COUNT] [-w WORD] [--help]

  -n COUNT  出力する回数（既定: 3）
  -w WORD   出力する文字列（既定: スロップ）
  --help    このヘルプを表示する（実用性はありません）
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -n)
      if [ $# -lt 2 ]; then
        echo "-n には値が必要です" >&2
        exit 2
      fi
      count="$2"
      shift 2
      ;;
    -w)
      if [ $# -lt 2 ]; then
        echo "-w には値が必要です" >&2
        exit 2
      fi
      word="$2"
      shift 2
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "不明な引数: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "$count" in
  ''|*[!0-9]*)
    echo "COUNT は 0 以上の整数で指定してください: $count" >&2
    exit 2
    ;;
esac

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  green=$'\033[32m'
  reset=$'\033[0m'
else
  green=""
  reset=""
fi

printf '%sスロップ生成を開始します（%s 回）%s\n' "$green" "$count" "$reset"
for i in $(seq 1 "$count"); do
  printf '%s回目: %s\n' "$i" "$word"
done

if [ -t 1 ]; then
  printf '\n（このスクリプトに実用性はありません）\n'
fi
