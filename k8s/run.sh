#!/usr/bin/env bash
# Docker の中の Kubernetes の中で、スロップと CI を動かす。
# 使い方: bash k8s/run.sh        全部動かす（クラスターは残る）
#         bash k8s/run.sh down   クラスターごと消す

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

compose() { docker compose -f k8s/compose.yaml "$@"; }
k() { compose exec -T cluster kubectl "$@"; }

if [[ "${1:-}" == "down" ]]; then
  compose down -v
  exit
fi

echo "==> イメージを用意します"
docker build -t ai-slop:k8s .
docker pull -q postgres:16-alpine

echo "==> コンテナの中に Kubernetes を建てます"
compose up -d --wait

echo "==> イメージをコンテナの中のコンテナへ運びます"
for image in ai-slop:k8s postgres:16-alpine; do
  docker save "$image" | compose exec -T cluster ctr -n k8s.io images import -
done

echo "==> スロップを分散します"
k delete namespace slop --ignore-not-found --wait
k apply -f /workspace/k8s/slop.yaml

# complete / failed がそろうまで待つ
deadline=$((SECONDS + 300))
while :; do
  states=$(k get jobs -n slop -o 'jsonpath={range .items[*]}{.metadata.name}={range .status.conditions[?(@.status=="True")]}{.type},{end}{"\n"}{end}')
  waiting=$(grep -cvE '=.*(Complete|Failed),' <<< "$states" || true)
  if ((waiting == 0)); then break; fi
  if ((SECONDS > deadline)); then
    echo "時間切れです。スロップが重すぎました"
    k get pods -n slop -o wide
    k describe pods -n slop
    exit 1
  fi
  sleep 2
done

failed=0
while IFS='=' read -r job conditions; do
  if [[ "$conditions" == *Failed* ]]; then
    mark="失敗"
    failed=1
  else
    mark="成功"
  fi
  echo
  echo "---- $job: $mark"
  k logs -n slop "job/$job" -c "$job" < /dev/null || true
done <<< "$states"

echo
k get pods -n slop < /dev/null
if ((failed)); then
  echo "失敗した Job があります"
  exit 1
fi
echo "$(wc -l <<< "$states") 個のコンテナに分けて、無事に何の役にも立ちませんでした。"
