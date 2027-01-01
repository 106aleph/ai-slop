#!/usr/bin/env bash
# 組み立てて、テストして、本当に使ってみる
set -euo pipefail
cd "$(dirname "$0")"
cargo test --quiet --release
cargo build --quiet --release

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sql() { ./target/release/slopsql "$tmp/shop.db" "$1"; }
sql "CREATE TABLE 言い訳 (id INTEGER PRIMARY KEY, 中身 TEXT NOT NULL, 使った回数 INTEGER)"
sql "INSERT INTO 言い訳 (中身, 使った回数) VALUES ('手元では動いた', 12), ('仕様です', 30), ('たぶん DNS', 7)"
sql "SELECT 中身, 使った回数 FROM 言い訳 WHERE 使った回数 > 10 ORDER BY 使った回数 DESC"
# 閉じて開き直しても残っている
test "$(sql "SELECT SUM(使った回数) FROM 言い訳" | sed -n 3p | tr -d ' ')" = 49

# ビューと索引も、開き直して使える
sql "CREATE VIEW 常習 AS SELECT * FROM 言い訳 WHERE 使った回数 > (SELECT AVG(使った回数) FROM 言い訳); CREATE INDEX 回数 ON 言い訳 (使った回数)"
sql "SELECT 中身 FROM 常習" | grep -q 仕様です
sql "EXPLAIN SELECT 中身 FROM 言い訳 WHERE 使った回数 > 10" | grep "索引 回数 の範囲で引く（2 行）"

# CSV にして、別の表に戻すと、同じになる
printf '%s\n' "CREATE TABLE 荷物 (名 TEXT, 数 INTEGER, 重さ REAL);" "INSERT INTO 荷物 VALUES ('a,\"b\"', 1, 2.5), ('', NULL, -1.0), (NULL, 3, NULL), ('改行
あり', 4, 0.1);" "CREATE TABLE 控え (名 TEXT, 数 INTEGER, 重さ REAL);" ".export 荷物 $tmp/a.csv" ".import $tmp/a.csv 控え" ".export 控え $tmp/b.csv" | ./target/release/slopsql "$tmp/csv.db"
cmp "$tmp/a.csv" "$tmp/b.csv"
python3 -c 'import csv, sys; rows = list(csv.reader(open(sys.argv[1], newline="", encoding="utf-8"))); assert rows[1] == ["a,\"b\"", "1", "2.5"] and rows[4][0] == "改行\nあり", rows' "$tmp/a.csv"
# 途中にだめな行があれば、1 行も入らない
printf '名,数\nx,1\ny,たぶん\n' > "$tmp/bad.csv"
if echo ".import $tmp/bad.csv 控え" | ./target/release/slopsql "$tmp/csv.db" 2>&1 | grep -v 入りません; then echo "だめな行を入れた"; exit 1; fi
test "$(./target/release/slopsql "$tmp/csv.db" "SELECT COUNT(*) FROM 控え" | sed -n 3p | tr -d ' ')" = 4
# 答えを本物の SQLite と比べる
if command -v python3 > /dev/null; then python3 compare.py ./target/release/slopsql; fi
