#!/usr/bin/env bash
# テストして、本物の dig で聞いてみる
set -euo pipefail
cd "$(dirname "$0")"
for file in slopdns lib/Slopdns/*.pm; do perl -Ilib -wc "$file" 2>&1 | grep -v 'syntax OK' && exit 1; done
prove -l t
./slopdns --check zones/slop.zone
if ./slopdns --check <(printf '%s\n' "\$ORIGIN x." "@ SOA a b 1 2 3 4 5") > /dev/null; then echo "NS がないのに通した"; exit 1; fi

work=$(mktemp -d)
cp zones/slop.zone "$work/slop.zone"
echo 0.0.0.0 ads.example > "$work/block"
port=$((20000 + RANDOM % 20000))
perl -w slopdns --port "$port" --block "$work/block" "$work/slop.zone" > "$work/log" 2>&1 &
server=$!
trap 'kill $server 2> /dev/null || true; rm -rf "$work"' EXIT
ask() { dig @127.0.0.1 -p "$port" +time=2 +tries=3 +noidnin +noidnout "$@"; }
for _ in $(seq 50); do grep -q 待って "$work/log" && break; sleep 0.1; done

test "$(ask +short www.slop A | tr '\n' ' ')" = 'ns1.slop. 127.0.0.1 '
test "$(ask +short slop MX)" = '10 mail.slop.'
test "$(ask +short +tcp _irc._tcp.slop SRV)" = '0 5 6667 ns1.slop.'
ask nothing.slop | grep -q 'status: NXDOMAIN'
ask example.com | grep -q 'status: REFUSED'
if ask +norec slop ANY | grep -iE 'warning|malformed|bad'; then exit 1; fi
year=$(($(TZ=Asia/Tokyo date +%Y) + 660))
ask +short "$(perl -Ilib -Mutf8 -MSlopdns::Name=to_ascii -e 'print to_ascii("皇紀.slop")')" TXT | perl -pe 's/\\(\d{3})/chr $1/ge' | tee /dev/stderr | grep -q "皇紀 $year 年"
# dig を使わずに聞く。日本語の名前も、そのまま
mine() { ./slopdns ask "@127.0.0.1:$port" "$@"; }
mine 皇紀.slop TXT | grep -q "皇紀 $year 年"
mine '12*3+4.計算.slop' TXT | tee /dev/stderr | grep -q "$(printf '\tTXT\t40$')"
mine 念のため.おうむ.slop TXT | grep -q '念のため、と言いましたか'
mine www.slop | grep -q "$(printf 'A\t127.0.0.1')"
if mine ない.slop > "$work/none"; then exit 1; fi
grep -q 'そんな名前はありません' "$work/none"
if mine ads.example > /dev/null; then exit 1; fi
# 全部もらうと、本物の dig と同じ数
test "$(mine slop AXFR | wc -l)" = "$(ask slop AXFR | grep -c '\sIN\s')"
# 書き直すと、止めずに読み直す。まちがえたら、前のまま
echo 'あとから A 192.0.2.99' >> "$work/slop.zone"
for _ in $(seq 50); do mine あとから.slop > /dev/null && break; sleep 0.1; done
mine あとから.slop | grep -q 192.0.2.99
echo 'だめ A 1.2.3' >> "$work/slop.zone"
for _ in $(seq 50); do grep -q 前のまま "$work/log" && break; sleep 0.1; done
mine あとから.slop | grep -q 192.0.2.99
kill "$server"
wait "$server" || true
cat "$work/log"
if grep -E ' at .* line ' "$work/log"; then exit 1; fi
grep -q よく聞かれた名前 "$work/log"
