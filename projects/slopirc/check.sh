#!/usr/bin/env bash
# 組み立てて、本当に何人かでつないで話してみる
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
kotlinc -Werror src/*.kt -include-runtime -d out/slopirc.jar 2> >(grep -v '^Picked up' >&2)
python3 test/talk.py java -Dstderr.encoding=UTF-8 -jar out/slopirc.jar
