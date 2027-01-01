use slopsql::{Database, Output, Value};

fn rows(db: &mut Database, sql: &str) -> String {
    match db.run(sql).unwrap_or_else(|e| panic!("{sql}: {e}")).pop() {
        Some(Output::Rows { rows, .. }) => rows.iter().map(|r| r.iter().map(Value::to_string).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join(" / "),
        other => format!("{other:?}"),
    }
}
fn fails(db: &mut Database, sql: &str, want: &str) {
    match db.run(sql) {
        Err(error) if error.0.contains(want) => {}
        other => panic!("{sql}: 「{want}」と断るはずが {other:?}"),
    }
}
fn shop() -> Database {
    let mut db = Database::memory();
    db.run("CREATE TABLE 缶 (id INTEGER PRIMARY KEY, 名前 TEXT NOT NULL, 値段 INTEGER, 棚 INTEGER);
            CREATE TABLE 棚 (id INTEGER PRIMARY KEY, 場所 TEXT);
            INSERT INTO 棚 VALUES (1, '上'), (2, '下'), (3, '裏');
            INSERT INTO 缶 (名前, 値段, 棚) VALUES ('たぶん茶', 120, 1), ('念のため水', 100, 1), ('革新ソーダ', 150, 2), ('謎', NULL, NULL);").unwrap();
    db
}

#[test]
fn expressions() {
    let mut db = Database::memory();
    for (sql, want) in [
        ("SELECT 1 + 2 * 3, (1 + 2) * 3, 7 / 2, 7.0 / 2, 7 % 4, -(-2)", "7 9 3 3.5 3 2"),
        ("SELECT 10 - 3 - 2, 'a' || 1 || 'b'", "5 a1b"),
        ("SELECT NULL = NULL, NULL AND FALSE, NULL OR TRUE, NOT NULL, NULL IS NULL", "NULL false true NULL true"),
        ("SELECT 2 IN (1, 2), 3 IN (1, NULL), 3 NOT IN (1, 2), 5 BETWEEN 1 AND 5", "true NULL true true"),
        ("SELECT 'スロップ' LIKE 'ス%プ', 'スロップ' LIKE '_ロ_', 'aab' LIKE '%ab', '' LIKE '%'", "true false true true"),
        ("SELECT CASE WHEN 1 > 2 THEN 'x' WHEN TRUE THEN 'y' END, COALESCE(NULL, 3), LENGTH('卵です'), TABUN(1)", "y 3 3 たぶん1"),
        ("SELECT 'it''s' -- 注釈", "it's"),
        ("SELECT SUBSTR('スロップ', 2, 2), UPPER('a'), ABS(-3)", "ロッ A 3"),
    ] {
        assert_eq!(rows(&mut db, sql), want, "{sql}");
    }
    fails(&mut db, "SELECT 1 / 0", "0 では割れません");
    fails(&mut db, "SELECT 9223372036854775807 + 1", "大きくなりすぎました");
    fails(&mut db, "SELECT 1 = 'a'", "種類が違う");
    fails(&mut db, "SELECT 'a", "閉じていません");
    fails(&mut db, "SELECT 1 2", "読めません");
    fails(&mut db, &format!("SELECT {}1{}", "(".repeat(5000), ")".repeat(5000)), "深すぎます");
}

#[test]
fn select_join_group_order() {
    let mut db = shop();
    assert_eq!(rows(&mut db, "SELECT 名前 FROM 缶 WHERE 値段 > 100 ORDER BY 値段 DESC"), "革新ソーダ / たぶん茶");
    assert_eq!(rows(&mut db, "SELECT id, 値段 FROM 缶 ORDER BY 値段, id LIMIT 2 OFFSET 1"), "2 100 / 1 120");
    assert_eq!(rows(&mut db, "SELECT k.名前, t.場所 FROM 缶 k JOIN 棚 t ON k.棚 = t.id ORDER BY k.id"), "たぶん茶 上 / 念のため水 上 / 革新ソーダ 下");
    assert_eq!(rows(&mut db, "SELECT t.場所, COUNT(k.id), SUM(k.値段) AS 合計 FROM 棚 t LEFT JOIN 缶 k ON t.id = k.棚 GROUP BY t.場所 ORDER BY 合計 DESC"), "上 2 220 / 下 1 150 / 裏 0 NULL");
    assert_eq!(rows(&mut db, "SELECT 棚, AVG(値段) FROM 缶 GROUP BY 棚 HAVING COUNT(*) > 1"), "1 110.0");
    assert_eq!(rows(&mut db, "SELECT COUNT(*), COUNT(値段), COUNT(DISTINCT 棚), MIN(名前), MAX(値段) FROM 缶"), "4 3 2 たぶん茶 150");
    assert_eq!(rows(&mut db, "SELECT COUNT(*), SUM(値段) FROM 缶 WHERE FALSE"), "0 NULL");
    assert_eq!(rows(&mut db, "SELECT DISTINCT 棚 FROM 缶 WHERE 棚 IS NOT NULL ORDER BY 1 DESC"), "2 / 1");
    // 等号でない結合も、同じ答えになる
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM 缶 a JOIN 缶 b ON a.id < b.id"), "6");
    fails(&mut db, "SELECT 名前, COUNT(*) FROM 缶", "GROUP BY に書くか");
    fails(&mut db, "SELECT id FROM 缶 JOIN 棚 ON 缶.棚 = 棚.id", "2 つの表にあります");
    fails(&mut db, "SELECT * FROM 缶 JOIN 缶 ON TRUE", "AS で別の名前");
    fails(&mut db, "SELECT 1 FROM 缶 WHERE COUNT(*) > 1", "HAVING");
    fails(&mut db, "SELECT ない FROM 缶", "ない という列はありません");
}

#[test]
fn constraints_leave_nothing_behind() {
    let mut db = shop();
    fails(&mut db, "INSERT INTO 缶 VALUES (10, 'a', 1, 1), (10, 'b', 1, 1)", "もうあります");
    fails(&mut db, "INSERT INTO 缶 VALUES (10, 'a', 1, 1), (1, 'b', 1, 1)", "もうあります");
    fails(&mut db, "INSERT INTO 缶 (値段) VALUES (1)", "名前 は空にできません");
    fails(&mut db, "INSERT INTO 缶 (名前, 値段) VALUES ('x', '高い')", "入りません");
    fails(&mut db, "UPDATE 缶 SET 値段 = 100 / (id - 3)", "0 では割れません");
    fails(&mut db, "UPDATE 缶 SET id = 1", "もうあります");
    assert_eq!(rows(&mut db, "SELECT COUNT(*), SUM(値段) FROM 缶"), "4 370");
    // 鍵の入れ替えは、終わったときに重なっていなければよい
    db.run("UPDATE 缶 SET id = 3 - id WHERE id < 3").unwrap();
    assert_eq!(rows(&mut db, "SELECT 名前 FROM 缶 WHERE id = 1"), "念のため水");
    assert_eq!(rows(&mut db, "SELECT 名前 FROM 缶 WHERE id = 2"), "たぶん茶");
    db.run("DELETE FROM 缶 WHERE id = 2").unwrap();
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM 缶 WHERE id = 2"), "0");
}

#[test]
fn transactions() {
    let mut db = shop();
    db.run("BEGIN; DELETE FROM 缶; DROP TABLE 棚; ROLLBACK").unwrap();
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM 缶 JOIN 棚 ON 缶.棚 = 棚.id"), "3");
    db.run("BEGIN; UPDATE 缶 SET 値段 = 1; COMMIT").unwrap();
    assert_eq!(rows(&mut db, "SELECT SUM(値段) FROM 缶"), "4");
    fails(&mut db, "COMMIT", "BEGIN していません");
}

fn place(name: &str) -> std::path::PathBuf {
    let path = std::env::temp_dir().join(format!("slopsql-{}-{name}", std::process::id()));
    let _ = std::fs::remove_file(&path);
    path
}

#[test]
fn survives_reopening_and_torn_writes() {
    let path = place("torn");
    let mut db = Database::open(&path).unwrap();
    db.run("CREATE TABLE a (id INTEGER PRIMARY KEY, x REAL, y BOOLEAN, z TEXT); INSERT INTO a VALUES (1, 2, TRUE, '卵')").unwrap();
    let first = std::fs::metadata(&path).unwrap().len();
    db.run("BEGIN; INSERT INTO a VALUES (2, 0.5, FALSE, NULL); INSERT INTO a VALUES (3, 1, NULL, ''); COMMIT").unwrap();
    assert!(matches!(Database::open(&path), Err(e) if e.0.contains("ほかで使っています")));
    db.run("BEGIN; DELETE FROM a").unwrap();
    drop(db);
    let whole = std::fs::read(&path).unwrap();
    // どこで切れても、確定した分だけが残る。半分だけ入った取引はない
    for cut in first as usize..=whole.len() {
        std::fs::write(&path, &whole[..cut]).unwrap();
        let mut db = Database::open(&path).unwrap();
        let want = if cut == whole.len() { "3" } else { "1" };
        assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM a"), want, "{cut} バイト目で切れた");
        db.run("INSERT INTO a (x) VALUES (9)").unwrap();
        drop(db);
        assert_eq!(rows(&mut Database::open(&path).unwrap(), "SELECT x FROM a ORDER BY id DESC LIMIT 1"), "9.0");
    }
    // 途中の 1 ビットが変わっても、気づく
    let mut bent = whole.clone();
    bent[first as usize + 20] ^= 1;
    std::fs::write(&path, &bent).unwrap();
    assert_eq!(rows(&mut Database::open(&path).unwrap(), "SELECT * FROM a"), "1 2.0 true 卵");
    std::fs::write(&path, "これは日記です。").unwrap();
    assert!(Database::open(&path).is_err());
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "これは日記です。");
    std::fs::remove_file(&path).unwrap();
}

#[test]
fn compacts() {
    let path = place("compact");
    let mut db = Database::open(&path).unwrap();
    db.run("CREATE TABLE a (id INTEGER PRIMARY KEY, x TEXT)").unwrap();
    for _ in 0..20 {
        db.run("DELETE FROM a; INSERT INTO a (x) VALUES ('スロップ'), ('スロップ')").unwrap();
    }
    let before = std::fs::metadata(&path).unwrap().len();
    assert!(db.compact().unwrap() > 0);
    assert!(std::fs::metadata(&path).unwrap().len() < before / 4);
    db.run("INSERT INTO a VALUES (100, 'あと')").unwrap();
    drop(db);
    assert_eq!(rows(&mut Database::open(&path).unwrap(), "SELECT COUNT(*), MAX(id) FROM a"), "3 100");
    std::fs::remove_file(&path).unwrap();
}

#[test]
fn big_enough() {
    let mut db = Database::memory();
    db.run("CREATE TABLE a (id INTEGER PRIMARY KEY, x INTEGER)").unwrap();
    let values: Vec<String> = (1..=20_000).map(|i| format!("({i}, {})", i % 100)).collect();
    db.run(&format!("INSERT INTO a VALUES {}", values.join(","))).unwrap();
    for i in 1..=2_000 {
        assert_eq!(rows(&mut db, &format!("SELECT x FROM a WHERE id = {}", i * 10)), (i * 10 % 100).to_string());
    }
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM a p JOIN a q ON p.id = q.id"), "20000");
}

#[test]
fn queries_in_queries() {
    let mut db = shop();
    assert_eq!(rows(&mut db, "SELECT 名前 FROM 缶 WHERE 値段 = (SELECT MAX(値段) FROM 缶)"), "革新ソーダ");
    assert_eq!(rows(&mut db, "SELECT 場所 FROM 棚 WHERE NOT EXISTS (SELECT 1 FROM 缶 WHERE 缶.棚 = 棚.id)"), "裏");
    assert_eq!(rows(&mut db, "SELECT 場所, (SELECT COUNT(*) FROM 缶 WHERE 棚 = t.id) AS 数 FROM 棚 t ORDER BY 数 DESC, 場所"), "上 2 / 下 1 / 裏 0");
    assert_eq!(rows(&mut db, "SELECT 場所 FROM 棚 WHERE id IN (SELECT 棚 FROM 缶 WHERE 値段 > 110) ORDER BY id"), "上 / 下");
    // 中に NULL があると、「ない」とは言い切れない
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM 棚 WHERE id NOT IN (SELECT 棚 FROM 缶)"), "0");
    assert_eq!(rows(&mut db, "SELECT NULL IN (SELECT 1 FROM 缶 WHERE FALSE), (SELECT 1 FROM 缶 WHERE FALSE)"), "false NULL");
    assert_eq!(rows(&mut db, "SELECT AVG(数) FROM (SELECT 棚, COUNT(*) AS 数 FROM 缶 GROUP BY 棚) AS t"), rows(&mut db, "SELECT 4 / 3.0"));
    assert_eq!(rows(&mut db, "SELECT id FROM 棚 UNION SELECT 棚 FROM 缶 WHERE 棚 IS NOT NULL ORDER BY id DESC LIMIT 2"), "3 / 2");
    assert_eq!(rows(&mut db, "SELECT 1 UNION ALL SELECT 1 EXCEPT SELECT 2"), "1");
    db.run("UPDATE 缶 SET 値段 = (SELECT MIN(値段) FROM 缶) WHERE 値段 IS NULL").unwrap();
    db.run("CREATE TABLE 控え (id INTEGER PRIMARY KEY, 名前 TEXT); INSERT INTO 控え (名前) SELECT 名前 FROM 缶 WHERE 値段 = 100 ORDER BY id").unwrap();
    assert_eq!(rows(&mut db, "SELECT * FROM 控え"), "1 念のため水 / 2 謎");
    // 自分を読みながら自分に足しても、終わる
    db.run("INSERT INTO 控え (名前) SELECT 名前 FROM 控え").unwrap();
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM 控え"), "4");
    fails(&mut db, "SELECT (SELECT id FROM 缶)", "4 行あります");
    fails(&mut db, "SELECT (SELECT id, 名前 FROM 缶)", "1 列だけ");
    fails(&mut db, "SELECT 1 FROM 缶 WHERE id IN (SELECT 名前 FROM 缶)", "種類が違う");
    fails(&mut db, "SELECT 1 UNION SELECT 1, 2", "列の数が違います");
    fails(&mut db, "SELECT 1 FROM 棚 WHERE EXISTS (SELECT 1 FROM 缶 WHERE ない = 1)", "ない という列はありません");
    fails(&mut db, &format!("SELECT {}1{}", "(SELECT ".repeat(5000), ")".repeat(5000)), "深すぎます");
    fails(&mut db, &format!("SELECT * FROM {}", "(SELECT * FROM ".repeat(5000)), "深すぎます");
    assert_eq!(rows(&mut db, &format!("SELECT {}1{}", "(SELECT ".repeat(45), ")".repeat(45))), "1");
}

#[test]
fn views_and_indexes() {
    let path = place("views");
    let mut db = Database::open(&path).unwrap();
    db.run("CREATE TABLE a (id INTEGER PRIMARY KEY, x INTEGER, \"変な \"\"名前\" TEXT);
            INSERT INTO a VALUES (1, 5, 'it''s'), (2, 7, 'b'), (3, 5, NULL);
            CREATE VIEW v AS SELECT x, COUNT(*) AS 数, 1.0 AS 一 FROM a WHERE \"変な \"\"名前\" IS NULL OR \"変な \"\"名前\" = 'it''s' GROUP BY x;
            CREATE INDEX 引く ON a (x); CREATE UNIQUE INDEX 一意 ON a (\"変な \"\"名前\")").unwrap();
    db.compact().unwrap();
    for _ in 0..2 {
        drop(db);
        db = Database::open(&path).unwrap();
        assert_eq!(rows(&mut db, "SELECT * FROM v"), "5 2 1.0");
        assert_eq!(rows(&mut db, "EXPLAIN SELECT * FROM a WHERE x = 5"), "a: 索引 引く で引く（2 行）");
    }
    assert_eq!(rows(&mut db, "EXPLAIN SELECT * FROM a WHERE x > 5 AND x <= 9"), "a: 索引 引く の範囲で引く（1 行）");
    assert_eq!(rows(&mut db, "EXPLAIN SELECT * FROM a WHERE x + 0 = 5"), "a: 全部見る（3 行）");
    assert_eq!(rows(&mut db, "SELECT id FROM a WHERE x > 5 AND x <= 9"), "2");
    assert_eq!(rows(&mut db, "SELECT id FROM a WHERE x > 9 AND x < 1"), "");
    fails(&mut db, "INSERT INTO a VALUES (4, 1, 'b')", "もうあります");
    fails(&mut db, "CREATE UNIQUE INDEX だめ ON a (x)", "UNIQUE にできません");
    fails(&mut db, "INSERT INTO v VALUES (1)", "ビューなので");
    fails(&mut db, "DROP TABLE v", "ビューなので");
    fails(&mut db, "CREATE VIEW w AS SELECT ない FROM a", "ない という列はありません");
    fails(&mut db, "CREATE TABLE v (x INTEGER)", "もうあります");
    db.run("INSERT INTO a (x) VALUES (1), (2)").unwrap(); // NULL は、いくつあってもよい
    db.run("BEGIN; DROP VIEW v; DROP INDEX 引く; ROLLBACK").unwrap();
    db.run("UPDATE a SET x = 100 WHERE x = 5; DELETE FROM a WHERE x = 7").unwrap();
    assert_eq!(rows(&mut db, "SELECT id FROM a WHERE x = 100"), "1 / 3");
    assert_eq!(rows(&mut db, "SELECT COUNT(*) FROM a WHERE x = 5 OR x = 7"), "0");
    assert_eq!(rows(&mut db, "SELECT * FROM v ORDER BY x DESC LIMIT 1"), "100 2 1.0");
    db.run("DROP INDEX 引く; DROP VIEW v").unwrap();
    drop(db);
    fails(&mut Database::open(&path).unwrap(), "SELECT * FROM v", "ありません");
    std::fs::remove_file(&path).unwrap();
}

/// 索引があってもなくても、答えは同じ。違うのは速さだけ。
#[test]
fn index_changes_nothing_but_speed() {
    let (mut plain, mut quick) = (Database::memory(), Database::memory());
    for db in [&mut plain, &mut quick] {
        db.run("CREATE TABLE a (id INTEGER PRIMARY KEY, x INTEGER, y REAL)").unwrap();
    }
    quick.run("CREATE INDEX i ON a (x); CREATE INDEX j ON a (y)").unwrap();
    let mut seed = 2687u64;
    let mut dice = |n: u64| {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) % n
    };
    for _ in 0..1_500 {
        let (op, n, m) = (["=", "<", ">", "<=", ">="][dice(5) as usize], dice(12), dice(12));
        let test = [format!("x {op} {n}"), format!("{n} {op} y"), format!("x BETWEEN {n} AND {m}"), format!("x {op} {n}.0 AND y > {m}"), format!("id {op} {n} AND x < {m}"), "x = NULL".into()][dice(6) as usize].clone();
        let sql = match dice(4) {
            0 => format!("INSERT INTO a (x, y) VALUES ({n}, {m}.5), (NULL, {n})"),
            1 => format!("UPDATE a SET x = {m}, y = y + 1 WHERE {test}"),
            2 if dice(4) == 0 => format!("DELETE FROM a WHERE {test}"),
            _ => format!("SELECT * FROM a WHERE {test}"),
        };
        assert_eq!(plain.run(&sql), quick.run(&sql), "{sql}");
    }
}
