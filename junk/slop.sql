-- 不要な SQL。`sqlite3 < junk/slop.sql` で動きます。
-- スロップを正規化した結果、本体と付録が別のテーブルになり、中身が行方不明になりました。

CREATE TEMP TABLE slop (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
CREATE TEMP TABLE appendix (slop_id INTEGER REFERENCES slop (id), length INTEGER NOT NULL);
CREATE TEMP TABLE content (slop_id INTEGER REFERENCES slop (id), body TEXT NOT NULL);

INSERT INTO slop (title) VALUES ('自己紹介'), ('設計書'), ('設計書の設計書');

-- 付録は本体の番号に応じて倍々で増える
WITH RECURSIVE grow (slop_id, length) AS (
  SELECT 1, 100
  UNION ALL
  SELECT slop_id + 1, length * 2 FROM grow WHERE slop_id < 3
)
INSERT INTO appendix SELECT slop_id, length FROM grow;

-- content への INSERT はありません。書くことがなかったためです。

SELECT
  slop.title AS 題名,
  appendix.length AS 付録の行数,
  coalesce(content.body, '（中身はありません）') AS 中身
FROM slop
JOIN appendix ON appendix.slop_id = slop.id
LEFT JOIN content ON content.slop_id = slop.id
ORDER BY appendix.length DESC;
