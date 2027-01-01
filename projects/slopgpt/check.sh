#!/usr/bin/env bash
# テストして、本当に育てて、書かせてみる
set -euo pipefail
cd "$(dirname "$0")"
if ! python3 -c 'import numpy' 2> /dev/null; then
  python3 -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
  PATH=$PWD/.venv/bin:$PATH
fi
python3 -m unittest discover -s tests

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
python3 -m slopgpt train data/slop.txt --model "$tmp/slop.npz" --steps 240 --every 80 --context 32 --width 64 --layers 2 | tee "$tmp/log"
# でたらめに当てるより、ずっとよくなっているか（log 512 = 6.2）
python3 - "$tmp/log" <<'PY'
import re
import sys

score = float(re.findall(r"本番 ([\d.]+)）", open(sys.argv[1], encoding="utf-8").read())[-1])
assert score < 5.1, score
PY
python3 -m slopgpt write "念のため" --model "$tmp/slop.npz" --count 60 --seed 1
python3 -m slopgpt write "たぶん" --model "$tmp/slop.npz" --many 3 --until "。" --again 1.3 --seed 2
# 続きから育てても、悪くはならない
python3 -m slopgpt train data/slop.txt --model "$tmp/slop.npz" --resume --steps 20 --every 20 --rate 1e-3
printf '1\n2\nx\n' | python3 -m slopgpt quiz --count 3 --seed 1 --model "$tmp/slop.npz" | tail -1 | grep '^3 問中'
printf '念のため、もう一度確認します。<b>\n𠮷野家\n' | python3 -m slopgpt show - --out "$tmp/slop.html" --model "$tmp/slop.npz"
python3 - "$tmp/slop.html" <<'PY'
import re
import sys

page = open(sys.argv[1], encoding="utf-8").read()
lines = re.findall(r"<p>(.*?)</p>", page)
shown = [re.sub(r"<[^>]*>", "", re.sub(r"<span>「.*?</span></span>", "</span>", line)) for line in lines]
assert shown[:2] == ["念のため、もう一度確認します。&lt;b&gt;", "𠮷野家"], shown
assert page.count("<figure>") == 8
PY
