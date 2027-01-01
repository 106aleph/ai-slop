# slopsql

ファイル 1 つに入る、小さな SQL データベースです。Rust の標準ライブラリだけで書いています。

## 使い方

```bash
cargo build --release
./target/release/slopsql shop.db
```

```sql
CREATE TABLE 言い訳 (id INTEGER PRIMARY KEY, 中身 TEXT NOT NULL, 使った回数 INTEGER);
INSERT INTO 言い訳 (中身, 使った回数) VALUES ('手元では動いた', 12), ('仕様です', 30);
SELECT 中身 FROM 言い訳 WHERE 使った回数 > 20;
```

ファイルを書かなければ、終わると消えます。`slopsql shop.db "SELECT ..."` のように、1 回だけ動かすこともできます。

Rust のプログラムからも使えます。

```rust
let mut db = slopsql::Database::open("shop.db")?;
let answers = db.run("SELECT COUNT(*) FROM 言い訳")?;
```

## できること

- `CREATE TABLE`、`DROP TABLE`、`INSERT`、`UPDATE`、`DELETE`
- `SELECT`: `JOIN`、`LEFT JOIN`、`WHERE`、`GROUP BY`、`HAVING`、`ORDER BY`、`LIMIT`、`OFFSET`、`DISTINCT`
- `COUNT`、`SUM`、`AVG`、`MIN`、`MAX`、`CASE`、`LIKE`、`IN`、`BETWEEN`、`COALESCE` など
- `BEGIN`、`COMMIT`、`ROLLBACK`
- `TABUN(x)`: どんな値にも「たぶん」を付けます

## 壊れにくさ

変更は、ファイルの後ろに書き足します。1 回の確定ごとに長さと CRC-32 が付き、ディスクに届いてから終わります。
途中で電源が落ちても、確定した分は残り、半分だけ入ることはありません。
テストでは、ファイルをすべての位置で切って、開き直せるか確かめています。

ファイルが太ったら、自分でまとめ直します。`.compact` で今すぐまとめることもできます。

## できないこと

- メモリーに入りきらない量（行は全部メモリーに載せます）
- 2 つのプログラムから同時に開くこと（2 つ目は断ります）
- 副問い合わせ、ビュー、主キー以外の索引

## テスト

```bash
bash check.sh
```

でたらめな問い合わせを 400 個作り、本物の SQLite と答えを比べます。
