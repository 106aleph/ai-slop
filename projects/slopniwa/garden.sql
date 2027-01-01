-- 庭のきまりの全部。外からは、表に 1 行入れるだけ
CREATE TABLE plant (pot INTEGER PRIMARY KEY CHECK (pot BETWEEN 0 AND 12), age REAL NOT NULL DEFAULT 0, lean REAL NOT NULL DEFAULT 0);
-- 花は、親から 1 つずつもらった、2 つの値を持つ
CREATE TABLE gene (pot INTEGER NOT NULL REFERENCES plant ON DELETE CASCADE, name TEXT NOT NULL, a INTEGER NOT NULL, b INTEGER NOT NULL, PRIMARY KEY (pot, name)) WITHOUT ROWID;
-- いろいろな値と、種に入っている多さ
CREATE TABLE allele (name TEXT NOT NULL, k INTEGER NOT NULL, value INTEGER NOT NULL, often INTEGER NOT NULL, PRIMARY KEY (name, k)) WITHOUT ROWID;
INSERT INTO allele VALUES
  ('赤', 0, 0, 7), ('赤', 1, 1, 3),
  ('青', 0, 0, 7), ('青', 1, 1, 3),
  ('黄', 0, 0, 7), ('黄', 1, 1, 3),
  ('丸み', 0, 0, 1), ('丸み', 1, 1, 1), ('丸み', 2, 2, 1),
  ('重ね', 0, 0, 6), ('重ね', 1, 1, 4),
  ('もよう', 0, 0, 7), ('もよう', 1, 1, 1), ('もよう', 2, 2, 1), ('もよう', 3, 3, 1),
  ('花びら', 0, 3, 2), ('花びら', 1, 5, 4), ('花びら', 2, 8, 2), ('花びら', 3, 13, 1),
  ('丈', 0, 0, 1), ('丈', 1, 1, 1), ('丈', 2, 2, 1),
  ('枝', 0, 0, 3), ('枝', 1, 1, 2), ('枝', 2, 2, 1),
  ('葉', 0, 0, 1), ('葉', 1, 1, 1), ('葉', 2, 2, 1);

-- さいころ。同じ番号から始めれば、同じ庭になる
CREATE TABLE dice (n INTEGER NOT NULL);
INSERT INTO dice VALUES (1);
CREATE TABLE thing (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
INSERT INTO thing (name) VALUES ('赤'), ('青'), ('黄'), ('丸み'), ('重ね'), ('もよう'), ('花びら'), ('丈'), ('枝'), ('葉'), ('ほか');
CREATE VIEW chance (name, hand, k, v) AS
  SELECT name, hand, k, y * y % 2147483629 / 1009 FROM (
    SELECT name, hand, k, (x * x + 12345) % 2147483647 AS y FROM (
      SELECT thing.name, hand.value AS hand, k.value AS k, (dice.n * 48271 + thing.id * 7368787 + hand.value * 1299709 + k.value * 15485863) % 2147483647 AS x
      FROM dice, thing, (SELECT 0 AS value UNION ALL SELECT 1 UNION ALL SELECT 2) AS hand, (SELECT 0 AS value UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3) AS k));
-- 種の中身。多い値ほど、よく当たる
CREATE VIEW draw (name, hand, value) AS
  SELECT name, hand, value FROM (
    SELECT a.name, c.hand, a.value, min(c.v * 1.0 / a.often) FROM allele AS a JOIN chance AS c ON c.name = a.name AND c.k = a.k GROUP BY a.name, c.hand);

-- 見た目。赤と青と黄は、2 つそろうと濃くなる。八重は、2 つそろわないと出ない。もようは、強いほうが出る
CREATE VIEW look AS
  SELECT pot, age, lean, red, blue, yellow, width, CASE WHEN rep >= 2 THEN 3 ELSE 1 END AS layers, mark, petals, tall, branch, leaf,
    CASE WHEN red > 1 AND blue > 1 AND yellow > 1 THEN '#2e2a33' ELSE printf('#%02x%02x%02x',
      max(40, 252 - blue * 85 - min(blue, yellow) * 40 + every * 30), max(40, 246 - red * 85 - blue * 55 - yellow * 14 + min(red, yellow) * 25 + min(blue, yellow) * 20 - every * 60), max(40, 240 - red * 80 - yellow * 92 + min(red, blue) * 60 - every * 70)) END AS color
  FROM (SELECT *, min(red, blue, yellow) AS every FROM (SELECT p.pot, p.age, p.lean,
      max(CASE WHEN name = '赤' THEN a + b ELSE 0 END) AS red, max(CASE WHEN name = '青' THEN a + b ELSE 0 END) AS blue, max(CASE WHEN name = '黄' THEN a + b ELSE 0 END) AS yellow,
      max(CASE WHEN name = '丸み' THEN a + b ELSE 0 END) AS width, max(CASE WHEN name = '重ね' THEN a + b ELSE 0 END) AS rep, max(CASE WHEN name = 'もよう' THEN max(a, b) ELSE 0 END) AS mark,
      max(CASE WHEN name = '花びら' THEN min(21, (a + b) / 2) ELSE 0 END) AS petals, max(CASE WHEN name = '丈' THEN a + b ELSE 0 END) AS tall, max(CASE WHEN name = '枝' THEN a + b ELSE 0 END) AS branch, max(CASE WHEN name = '葉' THEN a + b ELSE 0 END) AS leaf
    FROM plant AS p JOIN gene AS g ON g.pot = p.pot GROUP BY p.pot));
-- 言葉にできる特徴。まんなかの値には、名前がない
CREATE VIEW trait (pot, kind, word) AS
  SELECT pot, '色', CASE WHEN red > 1 AND blue > 1 AND yellow > 1 THEN '黒' WHEN red AND blue AND yellow THEN '茶色' WHEN red AND blue THEN '紫' WHEN red AND yellow THEN '橙色' WHEN blue AND yellow THEN '緑' WHEN red > 1 THEN '赤' WHEN red THEN '桃色' WHEN blue THEN '青' WHEN yellow THEN '黄色' ELSE '白' END FROM look
  UNION ALL SELECT pot, '形', CASE WHEN width < 2 THEN 'とがった花びら' ELSE '丸い花びら' END FROM look WHERE width <> 2
  UNION ALL SELECT pot, '重ね', CASE WHEN layers > 1 THEN '八重' ELSE '一重' END FROM look
  UNION ALL SELECT pot, 'もよう', CASE mark WHEN 1 THEN 'すじ' WHEN 2 THEN 'ふちどり' ELSE '目' END FROM look WHERE mark > 0
  UNION ALL SELECT pot, '花びら', CASE WHEN petals < 5 THEN '花びらが少ない' ELSE '花びらが多い' END FROM look WHERE petals NOT BETWEEN 5 AND 7
  UNION ALL SELECT pot, '丈', CASE WHEN tall < 2 THEN '背が低い' ELSE '背が高い' END FROM look WHERE tall <> 2
  UNION ALL SELECT pot, '枝', CASE WHEN branch = 0 THEN '一輪' ELSE '枝わかれ' END FROM look WHERE branch <> 1;

-- 育ちかた。くきは 1 節ずつのび、way の行に当たると枝が出る
CREATE TABLE way (step INTEGER NOT NULL, side INTEGER NOT NULL, need INTEGER NOT NULL);
INSERT INTO way VALUES (4, -1, 1), (5, 1, 2), (6, -1, 3), (7, 1, 4);
CREATE VIEW stem AS
  WITH RECURSIVE grow (pot, lane, step, rest, x, y, angle, long, lean, branch) AS (
    SELECT pot, 0, 0, 10, 0.0, 0.0, lean * 0.11, 2.9 + tall * 0.95, lean, branch FROM look
    UNION ALL
    SELECT g.pot, CASE WHEN turn.side THEN g.step ELSE g.lane END, g.step + 1, CASE WHEN turn.side THEN 4 ELSE g.rest - 1 END,
      g.x + sin(g.angle) * g.long, g.y + cos(g.angle) * g.long,
      CASE WHEN turn.side THEN g.angle + turn.side * 0.95 WHEN g.lane THEN g.angle * 0.8 ELSE g.angle + g.lean * 0.023 * (5 - g.step) END,
      CASE WHEN turn.side THEN g.long * 0.95 ELSE g.long END, g.lean, g.branch
    FROM grow AS g JOIN (SELECT 0 AS step, 0 AS side, 0 AS need UNION ALL SELECT step, side, need FROM way) AS turn
      ON turn.side = 0 AND g.rest > 0 OR turn.side <> 0 AND g.lane = 0 AND turn.step = g.step AND turn.need <= g.branch
  )
  SELECT * FROM grow;
-- 描くもの。1 行が、くき 1 節、葉 1 枚、花びら 1 枚
CREATE VIEW part (pot, z, kind, x, y, angle, long, wide, color, mark) AS
  SELECT s.pot, 0, 'くき', s.x, s.y, s.angle, s.long * min(1, max(0, p.age * 18 - s.step)), CASE WHEN s.lane THEN 1.1 ELSE 1.7 END, '#3f8f4f', 0
    FROM stem AS s JOIN plant AS p ON p.pot = s.pot WHERE s.rest > 0 AND p.age * 18 > s.step
  UNION ALL
  SELECT s.pot, 1, '葉', s.x, s.y, s.angle + CASE WHEN s.step % 2 THEN 1.05 ELSE -1.05 END, (13 - s.step * 0.9) * min(1, (p.age * 18 - s.step) / 5), 2.6 + l.leaf * 0.9, CASE WHEN l.leaf > 2 THEN '#57a85c' ELSE '#4a9a63' END, 0
    FROM stem AS s JOIN plant AS p ON p.pot = s.pot JOIN look AS l ON l.pot = s.pot WHERE s.lane = 0 AND s.step BETWEEN 1 AND 3 + l.tall / 2 AND p.age * 18 > s.step
  UNION ALL
  SELECT s.pot, 2 + s.step * 10 + layer.value, '花びら', s.x, s.y, 6.283185 * (petal.value + layer.value * 0.5) / l.petals + 0.3 * s.lane, (15 - l.branch * 1.5) * (1.22 - layer.value * 0.24) * open, min(0.62, 0.16 + l.width * 0.06 + 1.1 / l.petals), l.color, l.mark
    FROM (SELECT s.*, min(1, (p.age * 18 - s.step) / 3.5) AS open FROM stem AS s JOIN plant AS p ON p.pot = s.pot WHERE s.rest = 0 AND p.age * 18 > s.step) AS s JOIN look AS l ON l.pot = s.pot
      JOIN (SELECT 1 AS value UNION ALL SELECT 2 UNION ALL SELECT 3) AS layer ON layer.value <= l.layers
      JOIN (SELECT 0 AS value UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20) AS petal ON petal.value < l.petals
  UNION ALL
  SELECT s.pot, 9 + s.step * 10, 'しべ', s.x, s.y, 0, (3.2 - l.branch * 0.25) * min(1, (p.age * 18 - s.step) / 3.5), 1, CASE WHEN l.yellow > 1 OR l.red AND l.yellow THEN '#7a4a24' ELSE '#f2c230' END, 0
    FROM stem AS s JOIN plant AS p ON p.pot = s.pot JOIN look AS l ON l.pot = s.pot WHERE s.rest = 0 AND p.age * 18 > s.step;

-- 注文。0 番の鉢に、見本の花がある。wish の行だけ、見本と同じならよい
CREATE TABLE occasion (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
INSERT INTO occasion (name) VALUES ('だれの誕生日でもない日'), ('部長の異動祝い'), ('サーバーの三回忌'), ('仕様が決まったお祝い'), ('稟議が通った日'), ('謝りに行く日'), ('会議がなくなった日'), ('傘を返してもらった日'), ('有給の初日'), ('席替えの朝');
CREATE TABLE wish (kind TEXT PRIMARY KEY, word TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE shop (sent INTEGER NOT NULL);
INSERT INTO shop VALUES (0);
CREATE VIEW fits (pot) AS
  SELECT pot FROM plant AS p WHERE pot > 0 AND age >= 1 AND NOT EXISTS (
    SELECT kind, word FROM wish EXCEPT SELECT kind, word FROM trait WHERE trait.pot = p.pot);

-- ここから下は、命令。行を入れると、庭が動く
CREATE VIEW seed (pot) AS SELECT NULL;
CREATE TRIGGER seed_sown INSTEAD OF INSERT ON seed BEGIN
  INSERT INTO plant (pot, lean) SELECT coalesce(NEW.pot, (SELECT min(k) FROM (SELECT 1 AS k UNION ALL SELECT pot + 1 FROM plant WHERE pot BETWEEN 1 AND 11) WHERE k NOT IN (SELECT pot FROM plant))), v % 200 / 100.0 - 1 FROM chance WHERE name = 'ほか' AND hand = 0 AND k = 0 AND (NEW.pot IS NOT NULL OR (SELECT count(*) FROM plant WHERE pot > 0) < 12);
  INSERT INTO gene SELECT (SELECT max(rowid) FROM plant WHERE pot NOT IN (SELECT pot FROM gene)), t.name,
      (SELECT value FROM draw WHERE name = t.name AND hand = 1), (SELECT value FROM draw WHERE name = t.name AND hand = 2)
    FROM (SELECT DISTINCT name FROM allele) AS t WHERE EXISTS (SELECT 1 FROM plant WHERE pot NOT IN (SELECT pot FROM gene));
  UPDATE dice SET n = n + 1;
END;
-- 親から 1 つずつもらう。60 回に 1 回だけ、写しまちがえる
CREATE VIEW baby AS
  SELECT m.pot AS mother, f.pot AS father, m.name,
    CASE WHEN slip.v % 60 = 0 THEN (SELECT value FROM draw WHERE name = m.name AND hand = 1) WHEN c.v % 2 THEN m.a ELSE m.b END AS a,
    CASE WHEN d.v % 2 THEN f.a ELSE f.b END AS b
  FROM gene AS m JOIN gene AS f ON f.name = m.name
    JOIN chance AS c ON c.name = m.name AND c.hand = 0 AND c.k = 0 JOIN chance AS d ON d.name = m.name AND d.hand = 0 AND d.k = 1 JOIN chance AS slip ON slip.name = m.name AND slip.hand = 0 AND slip.k = 2;
CREATE VIEW marry (mother, father) AS SELECT NULL, NULL;
CREATE TRIGGER married INSTEAD OF INSERT ON marry WHEN (SELECT count(*) FROM plant WHERE pot IN (NEW.mother, NEW.father) AND age >= 1) = 2 AND (SELECT count(*) FROM plant WHERE pot > 0) < 12 BEGIN
  INSERT INTO plant (pot, lean) SELECT (SELECT min(k) FROM (SELECT 1 AS k UNION ALL SELECT pot + 1 FROM plant WHERE pot BETWEEN 1 AND 11) WHERE k NOT IN (SELECT pot FROM plant)), v % 200 / 100.0 - 1 FROM chance WHERE name = 'ほか' AND hand = 0 AND k = 0;
  INSERT INTO gene SELECT (SELECT pot FROM plant WHERE pot NOT IN (SELECT pot FROM gene)), name, a, b FROM baby WHERE mother = NEW.mother AND father = NEW.father;
  UPDATE dice SET n = n + 1;
END;
CREATE VIEW order_slip (wishes) AS SELECT NULL;
CREATE TRIGGER ordered INSTEAD OF INSERT ON order_slip BEGIN
  DELETE FROM gene WHERE pot = 0;
  DELETE FROM plant WHERE pot = 0;
  INSERT INTO seed VALUES (0);
  UPDATE plant SET age = 1 WHERE pot = 0;
  DELETE FROM wish;
  INSERT INTO wish SELECT kind, word FROM trait WHERE pot = 0 AND word <> '一重' ORDER BY kind <> '色', (length(word) * 7919 + unicode(word)) * (SELECT n FROM dice) % 65537 LIMIT NEW.wishes;
END;
CREATE VIEW deliver (pot) AS SELECT NULL;
CREATE TRIGGER delivered INSTEAD OF INSERT ON deliver WHEN NEW.pot IN (SELECT pot FROM fits) BEGIN
  DELETE FROM gene WHERE pot = NEW.pot;
  DELETE FROM plant WHERE pot = NEW.pot;
  UPDATE shop SET sent = sent + 1;
  INSERT INTO order_slip SELECT min(4, 2 + sent / 3) FROM shop;
END;
CREATE VIEW pull (pot) AS SELECT NULL;
CREATE TRIGGER pulled INSTEAD OF INSERT ON pull WHEN NEW.pot > 0 BEGIN
  DELETE FROM gene WHERE pot = NEW.pot;
  DELETE FROM plant WHERE pot = NEW.pot;
END;
CREATE VIEW sunshine (amount) AS SELECT NULL;
CREATE TRIGGER shone INSTEAD OF INSERT ON sunshine BEGIN
  UPDATE plant SET age = min(1, age + NEW.amount) WHERE age < 1;
END;
CREATE VIEW new_garden (number) AS SELECT NULL;
CREATE TRIGGER opened INSTEAD OF INSERT ON new_garden BEGIN
  DELETE FROM gene;
  DELETE FROM plant;
  UPDATE dice SET n = NEW.number % 1000000000;
  UPDATE shop SET sent = 0;
  INSERT INTO seed VALUES (1);
  INSERT INTO seed VALUES (2);
  INSERT INTO seed VALUES (3);
  INSERT INTO seed VALUES (4);
  INSERT INTO seed VALUES (5);
  INSERT INTO seed VALUES (6);
  UPDATE plant SET age = 1;
  INSERT INTO order_slip VALUES (2);
END;
