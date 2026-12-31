#!/usr/bin/env bash
# 画面をいろいろ開けるようにする。
# 使い方: bash admin/open.sh        全部起動して、URL を表示する
#         bash admin/open.sh down   全部止める（データは残る）
#
# 終了コード: 0 全部開いた / 3 Kubernetes だけ建たなかった / 4 Kubernetes は建ったが、スロップを分散できなかった / それ以外 開けなかった

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

screens=(slop-ledger slop-admin slop-dashboards slop-metrics slop-queue slop-storage slop-mail)

if [[ "${1:-}" == "down" ]]; then
  docker compose rm -sf slop-db "${screens[@]}"
  bash k8s/run.sh down
  rm -f admin/infra.html
  exit
fi

echo "==> 「いい感じ」の PostgreSQL を起動します"
docker compose up -d --wait slop-db
docker compose exec -T slop-db psql -q -U slop -v ON_ERROR_STOP=1 < junk/iikanji/schema.sql
docker compose exec -T slop-db psql -qAt -U slop -c "SELECT いい感じにして('管理画面')"

echo "==> 画面を起動します"
docker compose up -d --build "${screens[@]}"
# Kubernetes は、特権コンテナや cgroup がない環境では建たない。ほかの画面は使えるので、止まらずに進む
status=0
if bash k8s/run.sh; then
  k8s_screen="http://localhost:14466"
elif [[ -n "$(docker compose -f k8s/compose.yaml ps -q --status running cluster)" ]]; then
  k8s_screen="http://localhost:14466 （建ちましたが、スロップを分散できませんでした）"
  status=4
else
  status=3
  k8s_screen="建ちませんでした（理由は docker compose -f k8s/compose.yaml logs cluster）"
fi

if command -v tofu > /dev/null && [[ -s infra/terraform.tfstate ]]; then
  tofu -chdir=infra show -json | node infra/screen.mjs > admin/infra.html
  tofu_screen="admin/infra.html をブラウザで開く"
else
  tofu_screen="まだありません（infra/README.md のとおり apply してから、もう一度）"
fi

cat <<TEXT

開けるようになりました。

  監視盤            node admin/server.mjs を動かして、表示された URL を開く
  Kubernetes        $k8s_screen
  OpenTofu          $tofu_screen
  いい感じの監視    http://localhost:13000/d/iikanji
  無駄行台帳        http://localhost:18000 （slop / slop）
  PostgreSQL        http://localhost:18081/?pgsql=slop-db&username=slop&db=slop （パスワード slop）
  Prometheus        http://localhost:19090
  RabbitMQ          http://localhost:15672 （slop / slop）
  SeaweedFS         http://localhost:19001 （ファイル置き場。空です）
  メール            http://localhost:18025

閉じるときは bash admin/open.sh down です。
TEXT
exit "$status"
