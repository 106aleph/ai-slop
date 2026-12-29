-- 「いい感じ」を PostgreSQL で管理する。特に意味はありません。
-- compose.yaml の slop-db が初回起動時に読み込みます。何度流しても壊れません。

CREATE TABLE IF NOT EXISTS 解釈 (
  番号 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  内容 text NOT NULL UNIQUE
);

INSERT INTO 解釈 (内容) VALUES
  ('角を丸くしました'),
  ('余白を増やしました'),
  ('見出しを付けました'),
  ('文量を 3 倍にしました'),
  ('何もしていませんが、いい感じです'),
  ('全体的に、こう、いい感じにしました')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS いい感じ (
  番号 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  対象 text NOT NULL CHECK (btrim(対象) <> ''),
  解釈 text NOT NULL,
  期間 tstzrange NOT NULL CHECK (NOT isempty(期間)),
  -- いい感じのものは、同時に 1 つしか存在できない。業界の常識を制約にしたもの。
  CONSTRAINT いい感じは同時に一つまで EXCLUDE USING gist (期間 WITH &&)
);

CREATE OR REPLACE FUNCTION いい感じにして(何を text, 有効期間 interval DEFAULT '15 minutes')
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  今 timestamptz;
  前の いい感じ%ROWTYPE;
  やったこと text;
BEGIN
  -- 2 人が同時にいい感じにしようとしたら、順番に並んでもらう
  LOCK TABLE いい感じ IN SHARE ROW EXCLUSIVE MODE;
  今 := clock_timestamp();

  SELECT * INTO 前の FROM いい感じ WHERE upper(期間) > 今 ORDER BY 番号 DESC LIMIT 1;
  IF FOUND THEN
    今 := greatest(今, lower(前の.期間) + interval '1 microsecond');
    UPDATE いい感じ SET 期間 = tstzrange(lower(期間), 今) WHERE 番号 = 前の.番号;
  END IF;

  SELECT 内容 INTO やったこと FROM 解釈 ORDER BY random() LIMIT 1;
  INSERT INTO いい感じ (対象, 解釈, 期間) VALUES (何を, やったこと, tstzrange(今, 今 + 有効期間));

  RETURN format('%sをいい感じにしました。（%s）', 何を, やったこと)
    || CASE
         WHEN 前の.番号 IS NULL THEN ''
         WHEN 前の.対象 = 何を THEN ' さっきのは、いい感じではなかったことになりました。'
         ELSE format(' %sは、もういい感じではありません。', 前の.対象)
       END;
END;
$$;

CREATE OR REPLACE FUNCTION まだいい感じ(何が text)
RETURNS text
LANGUAGE sql
VOLATILE
AS $$
  SELECT coalesce(
    (
      SELECT CASE
        WHEN 期間 @> clock_timestamp() THEN
          format('いい感じです。あと %s 分くらいは。', ceil(extract(epoch FROM upper(期間) - clock_timestamp()) / 60))
        ELSE 'さっきまでは、いい感じでした。'
      END
      FROM いい感じ WHERE 対象 = 何が ORDER BY 番号 DESC LIMIT 1
    ),
    'いい感じだったことが、まだ一度もありません。'
  );
$$;

CREATE OR REPLACE VIEW いい感じの歴史 AS
SELECT
  対象,
  解釈,
  to_char(lower(期間), 'YYYY-MM-DD HH24:MI') AS いつから,
  CASE WHEN 期間 @> clock_timestamp() THEN '今もいい感じ' ELSE '過去の栄光' END AS 状態
FROM いい感じ
ORDER BY 番号 DESC;

-- Grafana 用の、見るだけの利用者。
-- Grafana はログインなしで見られるので、管理者の slop でつなぐと誰でも何でも実行できてしまう。
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'slop_viewer') THEN
    CREATE ROLE slop_viewer LOGIN PASSWORD 'slop';
  END IF;
END;
$$;
ALTER ROLE slop_viewer SET default_transaction_read_only = on;
ALTER ROLE slop_viewer SET statement_timeout = '10s';
GRANT SELECT ON いい感じ, いい感じの歴史 TO slop_viewer;
