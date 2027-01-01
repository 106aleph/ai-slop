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
