#!/usr/bin/env bash
# 皇紀何年になったか、紀元前 660 年から 1 年ずつ数える。660 を足せば一瞬で分かる。
set -euo pipefail

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  cat <<'EOF'
使い方: kouki.sh [西暦]

  西暦    1 から 99999 まで（既定: 日本時間の今年）
  --help  このヘルプを表示する（読んでいる間も、年は進みます）
EOF
  exit
fi

# tzdata がない Alpine でも日本時間になる書き方
seireki="${1:-$(TZ=JST-9 date +%Y)}"
if ! [[ "$seireki" =~ ^[1-9][0-9]{0,4}$ ]]; then
  echo "西暦は 1 から 99999 までの整数で指定してください: $seireki" >&2
  exit 2
fi

echo "紀元前 660 年から、1 年ずつ数えます。"
year=-660
kouki=1
while ((year < seireki)); do
  # 西暦 0 年はない。紀元前 1 年の次は、西暦 1 年
  year=$((year == -1 ? 1 : year + 1))
  kouki=$((kouki + 1))
done
echo "西暦 $seireki 年は、皇紀 $kouki 年です。"

# 明治 31 年勅令第 90 号。日本のうるう年は、今も皇紀で決めることになっている
if ((kouki % 4 == 0 && !((kouki - 660) % 100 == 0 && (kouki - 660) / 100 % 4 != 0))); then
  echo "$kouki は 4 で割り切れるので、うるう年です。"
else
  echo "うるう年ではありません。"
fi
echo "$((kouki - 1)) 回足しました。660 を 1 回足しても、同じ答えになります。"
