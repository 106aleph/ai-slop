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

# 答えを本物の SQLite と比べる
if command -v python3 > /dev/null; then python3 compare.py ./target/release/slopsql; fi
