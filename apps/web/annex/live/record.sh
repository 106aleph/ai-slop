#!/usr/bin/env bash
# 別館のうち、ページの中で動かせないものを本当に動かして、出てきたものを records/ に写し取る。
# 使い方: bash record.sh [名前…]   （書かなければ全部。それぞれの言語の道具がいる）
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
export LC_ALL=C.UTF-8 TZ=Asia/Tokyo GIT_AUTHOR_NAME=aleph GIT_AUTHOR_EMAIL=aleph@example.com GIT_COMMITTER_NAME=aleph GIT_COMMITTER_EMAIL=aleph@example.com
mkdir -p "$here/records"
work=$(mktemp -d)
cp -r "$here/../../../../projects" "$work/p"
trap 'kill $(jobs -p) 2> /dev/null || true; rm -rf "$work"' EXIT

# 打ったものと、出てきたものを、両方残す
run() { printf '$ %s\n' "$1"; eval "$1" 2>&1 || true; }
wait_for() { for _ in $(seq 100); do curl -s -o /dev/null "$1" && return; sleep 0.1; done; echo "$1 が起きません" >&2; return 1; }

show_slopgit() {
  go build -o "$work/bin/slopgit" .; mkdir "$work/diary"; cd "$work/diary"
  run 'slopgit init'
  echo '手元では動いた' > memo.txt; run 'slopgit add . && slopgit commit -m "最初のスロップ"'
  echo 'たぶん、もう動かない' >> memo.txt; run 'slopgit diff'
  run 'slopgit add . && slopgit commit -m "念のため直した"'
  run 'slopgit blame memo.txt'
  run 'slopgit tag v0.0.0.1 && slopgit log --oneline'
  run 'git log --oneline   # 本物の git でも読める'
  # 2 人が同じ行を直す
  (slopgit branch たぶん && slopgit checkout たぶん && echo 'たぶん、動く' > memo.txt && slopgit add . && slopgit commit -m "たぶん直した"
   slopgit checkout main && echo 'きっと、動く' > memo.txt && slopgit add . && slopgit commit -m "きっと直した") > /dev/null 2>&1
  run 'slopgit merge たぶん; cat memo.txt'
}
show_slopsql() {
  cargo build -q --release; cp target/release/slopsql "$work/bin"; cd "$work"
  run "slopsql shop.db \"CREATE TABLE 言い訳 (id INTEGER PRIMARY KEY, 中身 TEXT NOT NULL, 回数 INTEGER)\""
  run "slopsql shop.db \"INSERT INTO 言い訳 (中身, 回数) VALUES ('手元では動いた', 12), ('仕様です', 30), ('たぶん DNS', 7)\""
  run "slopsql shop.db \"SELECT 中身, 回数 FROM 言い訳 WHERE 回数 > 10 ORDER BY 回数 DESC\""
  run "slopsql shop.db \"SELECT COUNT(*), SUM(回数) FROM 言い訳\""
  run "slopsql shop.db \"SELECT 中身 FROM 言い訳 WHERE 回数 = (SELECT MAX(回数) FROM 言い訳)\""
  run "slopsql shop.db \"CREATE INDEX よく使う ON 言い訳 (回数); EXPLAIN SELECT * FROM 言い訳 WHERE 回数 > 20\""
  run "echo '.export 言い訳 iiwake.csv' | slopsql shop.db && cat iiwake.csv"
}
show_slopzip() {
  cargo build -q --release; cp target/release/slopzip "$work/bin"; cat src/*.rs README.md > "$work/memo.txt"; cd "$work"
  run 'wc -c memo.txt'
  run 'slopzip -k -9 memo.txt && wc -c memo.txt.gz'
  run 'slopzip -l memo.txt.gz'
  run 'gzip -t memo.txt.gz && echo 本物の gzip でも開けました'
  run 'slopzip -d -c memo.txt.gz | cmp - memo.txt && echo 元に戻りました'
  mkdir -p 提出; echo 'たぶん' > 提出/報告.txt; echo '最終版の最終版' > 提出/報告_最終_2.txt
  run 'slopzip -z 提出.zip 提出 && slopzip -l 提出.zip'
  run 'python3 -m zipfile -t 提出.zip   # 本物の道具でも調べる'
}
show_slopreversi() {
  run './slopreversi watch 6 2 | tail -12'
  run './slopreversi review d3c3c4c5b3'
}
show_slopssg() {
  cd "$work"; PATH=$work/p/slopssg:$PATH
  run 'slopssg new diary'
  run 'slopssg build diary'
  run 'find diary/public -type f | sort | head -12'
  run 'slopssg post diary 今日のスロップ && tail -3 diary/posts/*今日のスロップ.md'
}
show_slopgpt() {
  [ -e slop.npz ] || cp "${SLOPGPT:-/nonexistent}" slop.npz 2> /dev/null || python3 -m slopgpt train data/slop.txt > /dev/null
  run 'python3 -m slopgpt write "念のため" --seed 1'
  printf '念のため、確認しました。\n今朝、犬が海で泳いだ。\n' > memo.txt
  run 'python3 -m slopgpt smell memo.txt   # 数が小さいほど、スロップ'
  run 'python3 -m slopgpt write "念のため" --many 3 --until 。 --again 1.3 --seed 2'
}
show_slopproxy() {
  go build -o "$work/bin/slopproxy" .
  for port in 9001 9002 9003; do mkdir -p "$work/$port"; echo "$port 番が答えました" > "$work/$port/index.html"; python3 -m http.server "$port" --bind 127.0.0.1 --directory "$work/$port" > /dev/null 2>&1 & done
  wait_for 127.0.0.1:9001; wait_for 127.0.0.1:9003
  "$work/bin/slopproxy" -config slopproxy.json -quiet > /dev/null 2>&1 &
  wait_for 127.0.0.1:8098
  run 'for i in 1 2 3; do curl -s localhost:8098/api/; done'
  pkill -f 'http.server 9001'; sleep 2.5
  echo '# 9001 番を止めてみる'
  run 'for i in 1 2 3; do curl -s localhost:8098/api/; done'
  run 'curl -s localhost:8099/'
}
show_slopirc() {
  mkdir -p out; kotlinc src/*.kt -include-runtime -d out/slopirc.jar 2> /dev/null
  java -Dstderr.encoding=UTF-8 -jar out/slopirc.jar --port 6667 > /dev/null 2>&1 &
  sleep 3; python3 - <<'PY'
import socket, time
def join(name):
    one = socket.create_connection(("127.0.0.1", 6667), 5); one.settimeout(0.5)
    one.sendall(f"NICK {name}\r\nUSER {name} 0 * :{name}\r\n".encode()); time.sleep(.3); hear(one); return one
def hear(one):
    got = b""
    try:
        while True: got += one.recv(65536)
    except TimeoutError: pass
    return got.decode()
a, b = join("アレフ"), join("たぶん")
def say(name, one, line):
    print(f"{name} > {line}"); one.sendall((line + "\r\n").encode()); time.sleep(.2)
say("アレフ", a, "JOIN #スロップ"); say("たぶん", b, "JOIN #スロップ"); hear(a); hear(b)
say("アレフ", a, "PRIVMSG #スロップ :だれか動作確認した？"); print("たぶん <", hear(b).strip())
say("たぶん", b, "PRIVMSG #スロップ :CI がしました"); print("アレフ <", hear(a).strip())
c = join("遅刻"); say("遅刻", c, "JOIN #スロップ"); hear(c); say("遅刻", c, "PRIVMSG #スロップ :!さっき")
for line in hear(c).strip().splitlines(): print("遅刻 <", line)
hear(a); hear(b)
say("アレフ", a, "TOPIC #スロップ :人間募集中"); print("たぶん <", hear(b).strip())
hear(a); hear(c); say("アレフ", a, "PRIVMSG #スロップ :!投票 お昼 / カレー / たぶんカレー"); print("たぶん <", hear(b).strip())
hear(a); hear(c); say("たぶん", b, "PRIVMSG #スロップ :!しりとり"); print("アレフ <", hear(a).strip())
PY
}
show_slopregex() {
  bash check.sh > /dev/null 2>&1; cp _build/slopregex "$work/bin"; printf '念のため、確認しました。\nたぶん、動きます。\n動きました。\n念のため、もう一度確認しました。\n' > "$work/memo.txt"; cd "$work"
  run "slopregex -n '念のため|たぶん' memo.txt"
  run "slopregex -n -C 1 '^たぶん' memo.txt"
  run "slopregex -r '' '念のため、|たぶん、' memo.txt"
  run "slopregex --same '(a|b)*' '(a*b*)*'"
  run "slopregex --example '(念のため|たぶん)、(確認|大丈夫)(します|でした)。'"
  run "time slopregex -c '(a*)*b' <(head -c 100000 /dev/zero | tr '\\\\0' a)"
}
show_slopwiki() {
  SLOPWIKI_DB=$work/wiki.sqlite php -S 127.0.0.1:8123 -t public public/index.php > /dev/null 2>&1 &
  wait_for 127.0.0.1:8123/recent
  # 直す画面を開いて、合言葉と前の版をもらってから、書きこむ
  put() {
    curl -s -b "$work/jar" -c "$work/jar" -o "$work/form" "http://127.0.0.1:8123/page/$1/edit"
    token=$(sed -n 's/.*name="token" value="\([0-9a-f]*\)".*/\1/p' "$work/form" | head -1)
    base=$(sed -n 's/.*name="base" value="\([0-9]*\)".*/\1/p' "$work/form" | head -1)
    curl -s -b "$work/jar" -o /dev/null "http://127.0.0.1:8123/page/$1/edit" --data-urlencode "body=$2" -d "token=$token&base=$base"
  }
  put slop 'スロップは、[[AI]] が書いた文章です。'
  put slop 'スロップは、[[AI]] が念のため書いた文章です。'
  # shellcheck disable=SC2317,SC2329  # run の中から呼ぶ
  text() { python3 -c 'import html, re, sys; t = re.sub(r"<(script|style|nav|header|footer)[^>]*>.*?</\1>", "", sys.stdin.read(), flags=re.S); print("\n".join(x.strip() for x in html.unescape(re.sub(r"<[^>]+>", " ", t)).splitlines() if x.strip()))'; }
  run 'curl -s localhost:8123/page/slop | text | tail -4'
  run 'curl -s localhost:8123/page/slop/history | text | tail -8'
  put ひな形の見本 'たぶん、世界でいちばん速い。{{要出典}}'
  echo '# {{要出典}} と書いてみる'; run 'curl -s localhost:8123/page/ひな形の見本 | text | tail -4'
}
show_slopqueue() {
  export ELIXIR_ERL_OPTIONS=+fnu MIX_ENV=prod SLOPQUEUE_FILE=$work/queue.log SLOPQUEUE_PORT=4000; mix compile > /dev/null 2>&1
  mix run --no-halt > "$work/log" 2>&1 & wait_for 127.0.0.1:4000/counts
  run "curl -s localhost:4000/jobs -d '{\"name\": \"メモ\", \"args\": {\"text\": \"あとでやった\"}, \"in\": 1000}'"; echo
  run "curl -s localhost:4000/jobs -d '{\"name\": \"たぶんできる\"}'"; echo
  run "curl -s localhost:4000/jobs -d '{\"name\": \"メモ\", \"args\": {\"text\": \"片付け\"}, \"in\": \"いつか\"}'"; echo
  run 'curl -s localhost:4000/counts'; echo
  sleep 2.5
  echo '# 2 秒後'; run 'curl -s localhost:4000/counts'; echo
}
show_slopdns() {
  run './slopdns --check zones/slop.zone'
  perl slopdns --port 5353 --quiet zones/slop.zone > /dev/null 2>&1 & sleep 1
  ask() { dig @127.0.0.1 -p 5353 +short "$(perl -Ilib -Mutf8 -MSlopdns::Name=to_ascii -e 'use open ":std", ":utf8"; use Encode; print to_ascii(decode("UTF-8", $ARGV[0]))' "$1")" "${2:-A}" | perl -pe 's/\\(\d{3})/chr $1/ge'; }
  run './slopdns ask @127.0.0.1:5353 12*3+4.計算.slop TXT'
  run './slopdns ask @127.0.0.1:5353 おみくじ.slop TXT'
  for q in 'www.slop A' '皇紀.slop TXT' 'あした直す.たぶん.slop TXT' 'slop MX'; do printf '$ dig @127.0.0.1 -p 5353 +short %s\n' "$q"; read -r name kind <<< "$q"; ask "$name" "$kind"; done
}
show_slopedit() {
  cargo build -q --release; python3 - <<'PY'
import fcntl, os, pty, pyte, select, struct, tempfile, termios, time
folder = tempfile.mkdtemp(); path = folder + "/メモ.txt"
open(path, "w").write("念のため、確認しました。\nたぶん、大丈夫です。\n")
pid, fd = pty.fork()
if pid == 0: os.environ["TERM"] = "xterm-256color"; os.chdir(folder); os.execv(os.environ["EDITOR_BIN"], ["slopedit", "メモ.txt"])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 10, 58, 0, 0))
screen = pyte.Screen(58, 10); stream = pyte.ByteStream(screen)
def read(seconds=.5):
    end = time.time() + seconds
    while time.time() < end:
        if select.select([fd], [], [], .05)[0]: stream.feed(os.read(fd, 65536))
read(); os.write(fd, b"\x1b[B\x1b[B" + "本番では、まだ見ていません。".encode()); read(); os.write(fd, b"\r\x05"); read(1); os.write(fd, b"\x1b[H"); read(); os.write(fd, b"\x13"); read()
print("$ slopedit メモ.txt")
for line in screen.display:
    print("".join(line).rstrip())
os.kill(pid, 9)
PY
}
show_action() {
  cat > "$work/a.mjs" <<'JS'
const { addedLines } = await import(`${process.argv[2]}/src/diff.mjs`), { rules, inspect, score } = await import(`${process.argv[2]}/src/rules.mjs`), { report } = await import(`${process.argv[2]}/src/report.mjs`);
const patch = '@@ -1,1 +1,4 @@\n # 説明\n+念のため、確認しました。たぶん大丈夫です。\n+いかがでしたか？\n+速くなりました。';
const added = addedLines(patch, "# 説明\n念のため、確認しました。たぶん大丈夫です。\nいかがでしたか？\n速くなりました。\n"), { hits, letters } = inspect(added, rules());
console.log(report({ files: [{ path: 'README.md', hits }], points: score(hits, letters), letters }).replace(/<!--.*-->\n/g, ''));
JS
  printf '# PR で、README.md に 3 行足したときに付くコメント\n'; node "$work/a.mjs" "$PWD"
}
show_vscode() {
  printf '念のため、確認しました。\nいかがでしたか？\n速くなりました。\n' > "$work/memo.md"; npm ci --silent --no-audit --no-fund
  cat > "$work/v.mts" <<'JS'
import { readFileSync } from 'node:fs';
const { inspect, fixAll, score, verdict } = await import(`${process.argv[2]}/src/core.ts`);
const text = readFileSync(process.argv[3]!, 'utf8'), hits = inspect(text), points = score(text, 'markdown', hits);
console.log('# memo.md を開いたとき');
for (const [i, line] of text.trimEnd().split('\n').entries()) console.log(`${i + 1} │ ${line}`);
console.log(`\n右下: ${verdict(points)} ${points} 点（${hits.length} か所）\n\n# 「スロップ: 全部直す」を押したあと`);
for (const [i, line] of fixAll(text).text.trimEnd().split('\n').entries()) console.log(`${i + 1} │ ${line}`);
JS
  cp "$work/v.mts" ./v.mts; node --no-warnings --experimental-strip-types v.mts "$PWD" "$work/memo.md"
}

mkdir "$work/bin"; PATH=$work/bin:$PATH
declare -A how=([slop-action]=action [slop-vscode]=vscode)
all=(slopgit slopsql slopzip slopreversi slopssg slopgpt slopproxy slopirc slopregex slopwiki slopqueue slopdns slopedit slop-action slop-vscode)
for name in "${@:-${all[@]}}"; do
  rm -rf "$work"/{diary,memo.txt,memo.txt.gz}
  (cd "$work/p/$name"; export EDITOR_BIN=$work/p/slopedit/target/release/slopedit; "show_${how[$name]:-$name}"; jobs -p | xargs -r kill 2> /dev/null || true) 2>&1 | grep -v '^Picked up\|VM warning' | sed -e "s#$work#~#g" -e 's/[[:space:]]*$//' > "$here/records/$name.txt"
  echo "$name $(wc -l < "$here/records/$name.txt") 行"
done
