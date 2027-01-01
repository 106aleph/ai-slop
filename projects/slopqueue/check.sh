#!/usr/bin/env bash
# テストして、本当に立てて、途中で電源を落としてみる
set -euo pipefail
cd "$(dirname "$0")"
export LC_ALL=C.UTF-8 ELIXIR_ERL_OPTIONS=+fnu
mix format --check-formatted
MIX_ENV="test" mix compile --warnings-as-errors
mix test
MIX_ENV="prod" mix compile --warnings-as-errors

work=$(mktemp -d)
export SLOPQUEUE_FILE=$work/queue.log SLOPQUEUE_PORT=$((20000 + RANDOM % 20000)) MIX_ENV="prod"
at=http://127.0.0.1:$SLOPQUEUE_PORT
start() {
  erl -noshell -pa _build/prod/lib/*/ebin -pa "$(elixir -e 'IO.write(:code.lib_dir(:elixir))')/ebin" "$(elixir -e 'IO.write(:code.lib_dir(:logger))')/ebin" \
    -eval '{ok, _} = application:ensure_all_started(slopqueue).' > "$work/log" 2>&1 &
  server=$!
  for _ in $(seq 100); do curl -s "$at/counts" > /dev/null && return; sleep 0.1; done
  cat "$work/log"
  return 1
}
trap 'kill -9 $server 2> /dev/null; rm -rf "$work"' EXIT
start
for n in $(seq 20); do
  curl -sS "$at/jobs" -d "{\"name\": \"待つ\", \"args\": {\"ms\": 200}, \"in\": $((n * 20))}" > /dev/null
done
test "$(curl -sS -o /dev/null -w '%{http_code}' "$at/jobs" -d '{"name": 1}')" = 400
test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Origin: http://example.com' "$at/jobs" -d '{"name": "x"}')" = 403
curl -sS "$at/jobs" -d '{"name": "知らない仕事", "max": 1}'; echo
for bad in '"in": "そのうち"' '"cron": "61 * * * *"' '"priority": 10' '"after": [999]' '"cron": "* * * * *", "every": 1000'; do
  test "$(curl -sS -o /dev/null -w '%{http_code}' "$at/jobs" -d "{\"name\": \"x\", $bad}")" = 400
done
for word in あとで 明日 来週 いつか; do
  id=$(curl -sS "$at/jobs" -d "{\"name\": \"<b>$word\", \"in\": \"$word\", \"key\": \"$word\"}" | tr -dc 0-9)
  curl -sS "$at/jobs" -d "{\"name\": \"x\", \"key\": \"$word\"}" | grep -q same
  curl -sS "$at/" > "$work/page"
  grep -q "&lt;b&gt;$word" "$work/page"
  curl -sS -X DELETE "$at/jobs/$id" > /dev/null
done
kill -9 "$server"
wait "$server" 2> /dev/null || true
echo "電源を落としました"
start
curl -sS "$at/counts"; echo
for _ in $(seq 100); do
  counts=$(curl -sS "$at/counts")
  [[ $counts == *'"done":20'* && $counts == *'"dead":1'* ]] && { echo "$counts"; echo "1 つも消えませんでした"; exit 0; }
  sleep 0.1
done
echo "終わらない: $counts"
exit 1
