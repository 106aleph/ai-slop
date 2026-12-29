#!/usr/bin/env bash
# コンテナの中に MicroVM を立てて、スロップを出力したら電源を切る。
# 使い方: bash microvm/run.sh [回数]

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

docker build -t ai-slop-microvm -f microvm/Dockerfile .
docker run --rm --device /dev/kvm ai-slop-microvm "${1:-3}"
