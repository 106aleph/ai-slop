import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import open from 'sql.js';

const SQL = await open({ useOldExtensionFunctions: false });
const code = readFileSync(new URL('garden.sql', import.meta.url), 'utf8');
const garden = (number) => { const db = new SQL.Database(); db.run(code); db.run('INSERT INTO new_garden VALUES (?)', [number]); return db; };
const rows = (db, sql) => db.exec(sql)[0]?.values ?? [];
const one = (db, sql) => rows(db, sql)[0]?.[0];
const grow = (db) => db.run('INSERT INTO sunshine VALUES (1)');

test('同じ番号なら、同じ庭。ちがう番号なら、ちがう庭', () => {
  const all = (n) => JSON.stringify(rows(garden(n), 'SELECT * FROM part'));
  assert.equal(all(5), all(5)); assert.notEqual(all(5), all(6));
});
test('八重どうしの子は八重。一重に八重がかくれていれば、4 つに 1 つが八重', () => {
  const db = garden(3); const set = (a, b) => db.run(`UPDATE gene SET a = ${a}, b = ${b} WHERE name = '重ね'`);
  const brood = () => { let double = 0; for (let k = 0; k < 400; k++) { db.run('INSERT INTO marry VALUES (1, 2)'); double += one(db, 'SELECT layers > 1 FROM look WHERE pot = 7'); db.run('INSERT INTO pull VALUES (7)'); } return double; };
  set(1, 1); assert.ok(brood() > 385); set(0, 1); const some = brood(); assert.ok(some > 70 && some < 130, `${some}`);
});
test('子の値は、親のどちらかの値。まちがいは、たまにだけ', () => {
  const db = garden(8); let odd = 0;
  for (let k = 0; k < 300; k++) { db.run('INSERT INTO marry VALUES (1, 2)'); odd += one(db, 'SELECT count(*) FROM gene c JOIN gene m ON m.pot = 1 AND m.name = c.name JOIN gene f ON f.pot = 2 AND f.name = c.name WHERE c.pot = 7 AND NOT (c.a IN (m.a, m.b) AND c.b IN (f.a, f.b))'); db.run('INSERT INTO pull VALUES (7)'); }
  assert.ok(odd > 5 && odd < 70, `${odd}`);
});
test('遺伝子は、べつべつに伝わる', () => {
  const db = garden(9); db.run("UPDATE gene SET a = 0, b = 1 WHERE name IN ('赤', '青')"); const seen = [0, 0, 0, 0];
  for (let k = 0; k < 400; k++) { db.run('INSERT INTO marry VALUES (1, 2)'); seen[one(db, "SELECT sum(a * CASE name WHEN '赤' THEN 2 ELSE 1 END) FROM gene WHERE pot = 7 AND name IN ('赤', '青')")]++; db.run('INSERT INTO pull VALUES (7)'); }
  assert.ok(seen.every((many) => many > 65 && many < 140), `${seen}`);
});
test('どの花も、鉢の上のわくに入る', () => {
  for (let n = 1; n < 60; n++) { const [[left, right, low, high, many]] = rows(garden(n * 977), "SELECT min(x - long), max(x + long), min(y), max(y + long), count(*) FROM part WHERE kind <> '葉'"); assert.ok(left > -46 && right < 46 && low >= 0 && high < 92, `${n}: ${[left, right, low, high]}`); assert.ok(many < 3000); }
});
test('鉢は 12 こまで。つぼみは、親になれない', () => {
  const db = garden(4); db.run('INSERT INTO seed VALUES (NULL)'); db.run('INSERT INTO marry VALUES (1, 7)'); assert.equal(one(db, 'SELECT count(*) FROM plant WHERE pot > 0'), 7);
  for (let k = 0; k < 9; k++) db.run('INSERT INTO seed VALUES (NULL)'); grow(db); db.run('INSERT INTO marry VALUES (1, 2)'); assert.equal(one(db, 'SELECT count(*) FROM plant WHERE pot > 0'), 12);
  assert.equal(one(db, 'SELECT min(n) FROM (SELECT count(*) AS n FROM gene GROUP BY pot)'), 10);
  db.run('INSERT INTO pull VALUES (5)'); db.run('INSERT INTO seed VALUES (NULL)'); assert.equal(one(db, 'SELECT count(*) FROM plant WHERE pot = 5'), 1);
});
test('合わない花は届けられない。見本と同じ花なら届き、次の注文が来る', () => {
  const db = garden(12); db.run('UPDATE gene SET (a, b) = (SELECT s.a, s.b FROM gene AS s WHERE s.pot = 0 AND s.name = gene.name) WHERE pot = 3'); db.run("UPDATE gene SET a = 1 - a, b = 1 - b WHERE pot = 4 AND name IN ('赤', '青', '黄')");
  const bad = one(db, 'SELECT pot FROM plant WHERE pot > 0 AND pot NOT IN (SELECT pot FROM fits)'); db.run('INSERT INTO deliver VALUES (?)', [bad]); assert.equal(one(db, 'SELECT sent FROM shop'), 0);
  assert.ok(one(db, 'SELECT 3 IN (SELECT pot FROM fits)')); db.run('INSERT INTO deliver VALUES (3)'); assert.equal(one(db, 'SELECT sent FROM shop'), 1); assert.equal(one(db, 'SELECT count(*) FROM plant WHERE pot = 3'), 0); assert.ok(one(db, 'SELECT count(*) FROM wish') >= 2);
});
test('かけ合わせと、種だけで、注文を 6 つこなせる', () => {
  const db = garden(2687); let turns = 0; const score = 'SELECT p.pot, (SELECT count(*) FROM wish JOIN trait USING (kind, word) WHERE trait.pot = p.pot) AS s FROM plant AS p WHERE p.pot > 0 ORDER BY s DESC, pot';
  while (one(db, 'SELECT sent FROM shop') < 6 && turns++ < 700) {
    const fit = one(db, 'SELECT pot FROM fits'); if (fit) { db.run('INSERT INTO deliver VALUES (?)', [fit]); continue; }
    const list = rows(db, score); if (list.length > 11) for (const [pot] of list.slice(4)) db.run('INSERT INTO pull VALUES (?)', [pot]);
    db.run(turns % 2 && list.length > 1 ? `INSERT INTO marry VALUES (${list[0][0]}, ${list[turns % list.length][0]})` : 'INSERT INTO seed VALUES (NULL)'); grow(db);
  }
  assert.equal(one(db, 'SELECT sent FROM shop'), 6, `${turns}`); console.log(`# ${turns} 手`);
});
