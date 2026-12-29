#!/usr/bin/env python3
"""言い訳の在庫を SQLite で管理するだけのスクリプト。特に意味はありません。"""

from __future__ import annotations

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path

DEFAULT_DB = Path(__file__).with_name("excuses.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS excuses (
  id    INTEGER PRIMARY KEY,
  body  TEXT    NOT NULL UNIQUE,
  stock INTEGER NOT NULL CHECK (stock >= 0)
);

CREATE TABLE IF NOT EXISTS ledger (
  id        INTEGER PRIMARY KEY,
  excuse_id INTEGER NOT NULL REFERENCES excuses (id),
  delta     INTEGER NOT NULL,
  at        TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 在庫の増減をすべて記録する。監査の予定はない。
CREATE TRIGGER IF NOT EXISTS record_stock AFTER UPDATE OF stock ON excuses
BEGIN
  INSERT INTO ledger (excuse_id, delta) VALUES (NEW.id, NEW.stock - OLD.stock);
END;
"""

SEED = [
    ("手元では動いていました", 5),
    ("仕様です", 5),
    ("念のため残しました", 4),
    ("次の PR で直します", 3),
    ("キャッシュが残っているのだと思います", 3),
    ("スロップなので", 2),
]

# 在庫切れも立派な言い訳なので、言い訳が尽きることはない
LAST_RESORT = "言い訳の在庫を切らしておりまして"


def connect(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    if db.execute("SELECT count(*) FROM excuses").fetchone()[0] == 0:
        db.executemany("INSERT INTO excuses (body, stock) VALUES (?, ?)", SEED)
    db.commit()
    return db


def show(db: sqlite3.Connection) -> None:
    for body, stock in db.execute("SELECT body, stock FROM excuses ORDER BY stock DESC, id"):
        print(f"{stock:>3} 個  {body}")
    total = db.execute("SELECT sum(stock) FROM excuses").fetchone()[0]
    print(f"合計 {total} 個。反省の在庫は管理していません。")


def use(db: sqlite3.Connection) -> None:
    row = db.execute("SELECT id, body FROM excuses WHERE stock > 0 ORDER BY random() LIMIT 1").fetchone()
    if row is None:
        print(LAST_RESORT)
        return
    db.execute("UPDATE excuses SET stock = stock - 1 WHERE id = ?", (row[0],))
    print(row[1])


def restock(db: sqlite3.Connection) -> None:
    db.execute("UPDATE excuses SET stock = stock + 3")
    print("全品 3 個ずつ入荷しました。仕入れ先は明かせません。")


def audit(db: sqlite3.Connection) -> None:
    used = db.execute("SELECT count(*) FROM ledger WHERE delta < 0").fetchone()[0]
    print(f"これまでに {used} 回、言い訳をしました。")
    favorite = db.execute(
        """
        SELECT body, count(*) AS times FROM ledger JOIN excuses ON excuses.id = excuse_id
        WHERE delta < 0 GROUP BY excuse_id ORDER BY times DESC, excuse_id LIMIT 1
        """
    ).fetchone()
    if favorite:
        print(f"最多は「{favorite[0]}」の {favorite[1]} 回です。")
    print("監査結果: 問題があることに問題はありません。")


COMMANDS = {"list": show, "use": use, "restock": restock, "audit": audit}


def main() -> None:
    parser = argparse.ArgumentParser(description="言い訳の在庫を管理します。")
    parser.add_argument(
        "command",
        nargs="?",
        choices=COMMANDS,
        default="list",
        help="list: 一覧 / use: 1 つ使う / restock: 入荷 / audit: 監査",
    )
    parser.add_argument("--db", type=Path, default=DEFAULT_DB, help="データベースの場所")
    args = parser.parse_args()

    with closing(connect(args.db)) as db, db:
        COMMANDS[args.command](db)


if __name__ == "__main__":
    main()
