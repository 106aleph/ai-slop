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

```sql
CREATE VIEW 常習 AS SELECT * FROM 言い訳 WHERE 使った回数 > (SELECT AVG(使った回数) FROM 言い訳);
SELECT 中身 FROM 常習;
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
- `SELECT` の中の `SELECT`: 値として、`IN (…)`、`EXISTS (…)`、`FROM (…)`。外の行の列も見られます
- `UNION`、`UNION ALL`、`INTERSECT`、`EXCEPT`、`INSERT INTO … SELECT`
- `CREATE VIEW`: 長い `SELECT` に名前を付けて、表のように使います
- `CREATE INDEX`、`CREATE UNIQUE INDEX`: 全部の行を見なくても、`=` や `<` で引けます。`EXPLAIN SELECT …` で、どう探すつもりか聞けます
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
- 2 つ以上の列にまたがる索引と、結合のときに索引を使うこと（その場で作ります）
- `WITH`、ウィンドウ関数、トリガー

## テスト

```bash
bash check.sh
```

でたらめな問い合わせを 800 個作り、本物の SQLite と答えを比べます。索引があってもなくても同じ答えになるかも、1,500 回変えながら比べます。
