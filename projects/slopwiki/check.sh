#!/usr/bin/env bash
# 書き方を確かめて、テストして、本当に立てて書きこむ
set -euo pipefail
cd "$(dirname "$0")"
find . -name '*.php' -print0 | xargs -0 -n1 php -l > /dev/null
php tests/run.php

work=$(mktemp -d)
port=$((20000 + RANDOM % 20000))
SLOPWIKI_DB=$work/wiki.sqlite PHP_CLI_SERVER_WORKERS=4 php -S "127.0.0.1:$port" -t public public/index.php 2> "$work/log" &
server=$!
trap 'kill $server 2> /dev/null; rm -rf "$work"' EXIT
at=http://127.0.0.1:$port
ask() { curl -sS -b "$work/jar" -c "$work/jar" "$@"; }
for _ in $(seq 50); do ask -o /dev/null "$at/recent" 2> /dev/null && break; sleep 0.1; done

page=$at/page/%E3%82%B9%E3%83%AD%E3%83%83%E3%83%97
ask -L "$at/" | grep -q 'ようこそ'
token=$(ask "$page/edit" | sed -n 's/.*name="token" value="\([0-9a-f]*\)".*/\1/p')
ask -o /dev/null -w '書きこみ %{http_code}\n' "$page/edit" --data-urlencode 'body=念のため、書きました。[[はじめに]]' -d "token=$token&base=0"
ask "$page" | grep -q '念のため、書きました。'
test "$(curl -sS -o /dev/null -w '%{http_code}' "$page/edit" -d 'body=x&base=0&token=x')" = 403
ask -I "$page" | grep -q "default-src 'none'"

# 20 人が同時に、同じ新しいページを書く。通るのは 1 人だけのはず
jobs=()
for _ in $(seq 20); do
  curl -sS -b "$work/jar" -o /dev/null -w '%{http_code}\n' "$at/page/same/edit" -d "body=$RANDOM$RANDOM&base=0&token=$token" >> "$work/codes" &
  jobs+=($!)
done
wait "${jobs[@]}"
sort "$work/codes" | uniq -c
test "$(grep -c 303 "$work/codes")" = 1
test "$(grep -c 409 "$work/codes")" = 19
if grep -iE 'warning|fatal|deprecated' "$work/log"; then exit 1; fi
echo "同時に書いても、だれの文章も黙って消えませんでした"
