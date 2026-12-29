-- いい感じかどうかの試験。終わったら全部なかったことにします。
BEGIN;

DO $$
DECLARE
  今いい感じの数 integer;
BEGIN
  ASSERT まだいい感じ('試験用の README') LIKE '%まだ一度もありません%';

  ASSERT いい感じにして('試験用の README') LIKE '試験用の READMEをいい感じにしました%';
  ASSERT まだいい感じ('試験用の README') LIKE 'いい感じです%15 分%';

  ASSERT いい感じにして('試験用の設計書') LIKE '%試験用の READMEは、もういい感じではありません。';
  ASSERT まだいい感じ('試験用の README') LIKE 'さっきまでは%';
  ASSERT いい感じにして('試験用の設計書') LIKE '%いい感じではなかったことになりました。';

  SELECT count(*) INTO 今いい感じの数 FROM いい感じ WHERE 期間 @> clock_timestamp();
  ASSERT 今いい感じの数 = 1;

  ASSERT has_table_privilege('slop_viewer', 'いい感じ', 'SELECT');
  ASSERT NOT has_table_privilege('slop_viewer', 'いい感じ', 'INSERT, UPDATE, DELETE, TRUNCATE');
  ASSERT NOT (SELECT rolsuper FROM pg_roles WHERE rolname = 'slop_viewer');

  BEGIN
    INSERT INTO いい感じ (対象, 解釈, 期間)
    VALUES ('割り込み', '並ばずにいい感じになろうとした', tstzrange(clock_timestamp(), NULL));
    RAISE EXCEPTION 'いい感じのものが 2 つ存在しています';
  EXCEPTION WHEN exclusion_violation THEN
    NULL;
  END;
END;
$$;

ROLLBACK;

SELECT 'いい感じです' AS 試験結果;
