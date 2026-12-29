//! 言い訳の在庫を SQLite で管理するだけのコマンド。特に意味はありません。
//! `cargo run --manifest-path junk/excuses/Cargo.toml -- use` で動きます。

use rusqlite::{params, Connection, OptionalExtension, Result};
use std::path::{Path, PathBuf};
use std::{env, process};

const USAGE: &str = "使い方: excuses [list|use|restock|audit] [--db PATH]

  list     在庫の一覧（既定）
  use      言い訳を 1 つ使う
  restock  全品 3 個ずつ入荷する
  audit    これまでの言い訳を監査する";

const SCHEMA: &str = "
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
";

const SEED: [(&str, i64); 6] = [
    ("手元では動いていました", 5),
    ("仕様です", 5),
    ("念のため残しました", 4),
    ("次の PR で直します", 3),
    ("借用チェッカーに止められまして", 3),
    ("スロップなので", 2),
];

/// 在庫切れも立派な言い訳なので、言い訳が尽きることはない。
const LAST_RESORT: &str = "言い訳の在庫を切らしておりまして";

/// 言い訳の倉庫。所有権は Rust が管理するが、責任の所在は管理しない。
struct Warehouse {
    db: Connection,
}

impl Warehouse {
    fn open(path: &Path) -> Result<Self> {
        Self::prepare(Connection::open(path)?)
    }

    fn prepare(mut db: Connection) -> Result<Self> {
        db.execute_batch(SCHEMA)?;
        let tx = db.transaction()?;
        let kinds: i64 = tx.query_row("SELECT count(*) FROM excuses", [], |row| row.get(0))?;
        if kinds == 0 {
            for (body, stock) in SEED {
                tx.execute(
                    "INSERT INTO excuses (body, stock) VALUES (?1, ?2)",
                    params![body, stock],
                )?;
            }
        }
        tx.commit()?;
        Ok(Self { db })
    }

    fn list(&self) -> Result<Vec<(String, i64)>> {
        self.db
            .prepare("SELECT body, stock FROM excuses ORDER BY stock DESC, id")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect()
    }

    fn take(&self) -> Result<Option<String>> {
        self.db
            .query_row(
                "UPDATE excuses SET stock = stock - 1
                 WHERE id = (SELECT id FROM excuses WHERE stock > 0 ORDER BY random() LIMIT 1)
                 RETURNING body",
                [],
                |row| row.get(0),
            )
            .optional()
    }

    fn restock(&self) -> Result<usize> {
        self.db.execute("UPDATE excuses SET stock = stock + 3", [])
    }

    fn times_used(&self) -> Result<i64> {
        self.db
            .query_row("SELECT count(*) FROM ledger WHERE delta < 0", [], |row| {
                row.get(0)
            })
    }

    fn favorite(&self) -> Result<Option<(String, i64)>> {
        self.db
            .query_row(
                "SELECT body, count(*) AS times
                 FROM ledger JOIN excuses ON excuses.id = excuse_id
                 WHERE delta < 0 GROUP BY excuse_id ORDER BY times DESC, excuse_id LIMIT 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
    }
}

fn run(command: &str, db: &Path) -> Result<()> {
    let warehouse = Warehouse::open(db)?;
    match command {
        "use" => println!(
            "{}",
            warehouse.take()?.unwrap_or_else(|| LAST_RESORT.to_string())
        ),
        "restock" => {
            warehouse.restock()?;
            println!("全品 3 個ずつ入荷しました。仕入れ先は明かせません。");
        }
        "audit" => {
            println!(
                "これまでに {} 回、言い訳をしました。",
                warehouse.times_used()?
            );
            if let Some((body, times)) = warehouse.favorite()? {
                println!("最多は「{body}」の {times} 回です。");
            }
            println!("監査結果: メモリは安全です。言い訳の安全性は対象外です。");
        }
        _ => {
            let excuses = warehouse.list()?;
            for (body, stock) in &excuses {
                println!("{stock:>3} 個  {body}");
            }
            let total: i64 = excuses.iter().map(|(_, stock)| stock).sum();
            println!("合計 {total} 個。反省の在庫は管理していません。");
        }
    }
    Ok(())
}

fn fail(message: &str) -> ! {
    eprintln!("{message}\n\n{USAGE}");
    process::exit(2);
}

fn default_db() -> PathBuf {
    // リポジトリの直下で動かしたときは、言い訳を junk/ にしまう
    if Path::new("junk").is_dir() {
        PathBuf::from("junk/excuses.db")
    } else {
        PathBuf::from("excuses.db")
    }
}

fn main() {
    let mut command = None;
    let mut db = default_db();
    let mut args = env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--help" | "-h") => {
                println!("{USAGE}");
                return;
            }
            Some("--db") => match args.next() {
                Some(path) => db = PathBuf::from(path),
                None => fail("--db には場所が必要です"),
            },
            Some(name @ ("list" | "use" | "restock" | "audit")) if command.is_none() => {
                command = Some(name.to_string());
            }
            _ => fail(&format!("不明な引数です: {}", arg.to_string_lossy())),
        }
    }

    if let Err(error) = run(command.as_deref().unwrap_or("list"), &db) {
        eprintln!("言い訳を取り出せませんでした（これは言い訳ではありません）: {error}");
        process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn warehouse() -> Warehouse {
        Warehouse::prepare(Connection::open_in_memory().unwrap()).unwrap()
    }

    fn total(warehouse: &Warehouse) -> i64 {
        warehouse.list().unwrap().iter().map(|(_, n)| n).sum()
    }

    #[test]
    fn 在庫は使うと減り_やがて尽きる() {
        let w = warehouse();
        assert_eq!(total(&w), 22);
        for _ in 0..22 {
            assert!(w.take().unwrap().is_some());
        }
        assert_eq!(total(&w), 0);
        assert_eq!(w.take().unwrap(), None);
        assert_eq!(w.times_used().unwrap(), 22);
        assert_eq!(w.favorite().unwrap().unwrap().1, 5);
    }

    #[test]
    fn 入荷すると全品_3_個ずつ増える() {
        let w = warehouse();
        assert_eq!(w.restock().unwrap(), 6);
        assert_eq!(total(&w), 40);
        assert_eq!(w.times_used().unwrap(), 0);
    }
}
