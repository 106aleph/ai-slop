#!/usr/bin/env bash
# 組み立てて、テストして、本当に 3 台へ振り分けてみる
set -euo pipefail
cd "$(dirname "$0")"
test -z "$(gofmt -l .)" || { gofmt -d .; exit 1; }
go vet ./...
go test -race ./...

tmp=$(mktemp -d)
trap 'kill $(jobs -p) 2> /dev/null || true; rm -rf "$tmp"' EXIT
go build -o "$tmp/slopproxy" .
"$tmp/slopproxy" -config slopproxy.json -check
for port in 9001 9002 9003; do
  mkdir "$tmp/$port"
  echo "$port" > "$tmp/$port/index.html"
  python3 -m http.server "$port" --bind 127.0.0.1 --directory "$tmp/$port" > /dev/null 2>&1 &
  eval "pid$port=$!"
done
cp slopproxy.json "$tmp/config.json"
"$tmp/slopproxy" -config "$tmp/config.json" -quiet &
proxy=$!
ask() { curl -s --noproxy 127.0.0.1 --max-time 5 "$@"; }
for _ in $(seq 50); do [ "$(ask http://127.0.0.1:8098/)" = 9003 ] && break; sleep 0.1; done
test "$(ask http://127.0.0.1:8098/)" = 9003
ask http://127.0.0.1:8098/api/ | grep -E '9001|9002'
# 1 台止めても、頼んだ人には気づかれない
kill "${pid9001:?}"
for _ in $(seq 20); do test "$(ask http://127.0.0.1:8098/api/)" = 9002; done
sleep 2.5
ask http://127.0.0.1:8099/
ask http://127.0.0.1:8099/metrics | grep 'server_up' | grep -q '9001"} 0'
# 動かしたまま設定を替える。書き間違えたら、前のまま続ける
sed -i 's/9003/9002/' "$tmp/config.json"
kill -HUP "$proxy"
for _ in $(seq 50); do [ "$(ask http://127.0.0.1:8098/)" = 9002 ] && break; sleep 0.1; done
echo '{' > "$tmp/config.json"
kill -HUP "$proxy"
sleep 0.3
test "$(ask http://127.0.0.1:8098/)" = 9002
kill -TERM "$proxy"
wait "$proxy"
echo "止まるところまで、うまくいきました"
