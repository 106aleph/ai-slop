import test from 'node:test';
import assert from 'node:assert/strict';
import { dice, Game, HEIGHT, KINDS, today, WIDTH } from './rules.ts';

const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const run = (game: Game, seconds: number) => { for (let i = 0; i < seconds * 60; i++) game.step(); };
const kinds = (game: Game) => [...game.papers.values()].map(({ kind }) => kind).sort();

test('同じスロップがぶつかると、1 つ大きくなって点が入る', () => {
  const game = new Game();
  game.add(0, 200, 400);
  game.add(0, 205, 350);
  run(game, 2);
  assert.deepEqual(kinds(game), [1]);
  assert.equal(game.score, 1);
});

test('違うスロップは、くっつかない', () => {
  const game = new Game();
  game.add(0, 200, 400);
  game.add(1, 205, 350);
  run(game, 2);
  assert.deepEqual(kinds(game), [0, 1]);
  assert.equal(game.score, 0);
});

test('3 つ同時にぶつかっても、2 つだけがくっつく', () => {
  const game = new Game();
  for (const x of [172, 200, 228]) game.add(0, x, 540);
  run(game, 2);
  assert.deepEqual(kinds(game), [0, 1]);
});

test('いちばん大きいスロップどうしは、消えてなくなる', () => {
  const game = new Game();
  const merged: number[] = [];
  game.onMerge = ({ kind }) => merged.push(kind);
  game.add(KINDS.length - 1, 200, 440);
  game.add(KINDS.length - 1, 210, 200);
  run(game, 3);
  assert.deepEqual(kinds(game), []);
  assert.deepEqual(merged, [-1]);
  assert.equal(game.score, 200);
});

test('続けて落とせず、箱の外にも落とせない', () => {
  const game = new Game(seeded(1));
  assert.equal(game.drop(-999), true);
  assert.equal(game.drop(200), false);
  run(game, 1);
  assert.equal(game.drop(9999), true);
  run(game, 3);
  for (const { body, kind } of game.papers.values()) {
    const { radius } = KINDS[kind]!;
    assert.ok(body.position.x > radius - 3 && body.position.x < WIDTH - radius + 3 && body.position.y < HEIGHT - radius + 3);
  }
});

test('今日の箱は、だれが遊んでも同じ順番。次の日は変わる', () => {
  const order = (day: string) => { const game = new Game(dice(day)); return Array.from({ length: 30 }, () => { game.drop(200); const { next } = game; game.papers.clear(); run(game, 0.6); return next; }).join(''); };
  assert.equal(order('2027-01-01'), order('2027-01-01'));
  assert.notEqual(order('2027-01-01'), order('2027-01-02'));
  assert.equal(today(new Date('2026-12-31T15:00:00Z')), '2027-01-01', '日本の 0 時に変わる');
  const roll = dice('偏り');
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < 5000; i++) counts[Math.floor(roll() * 5)]!++;
  assert.ok(counts.every((count) => count > 850 && count < 1150), String(counts));
});

test('揺らすと動き、3 回まで。箱からは出ない', () => {
  const game = new Game(seeded(3));
  assert.equal(game.shake(), false, '空の箱は揺らせない');
  for (const [i, kind] of [5, 3, 0, 4, 1, 2].entries()) game.add(kind, 60 + i * 55, 500 - (i % 2) * 120);
  run(game, 3);
  const places = () => [...game.papers.values()].map(({ body }) => Math.round(body.position.x)).join();
  const before = places();
  assert.equal(game.shake(), true);
  run(game, 2);
  assert.notEqual(places(), before);
  assert.deepEqual([game.shake(), game.shake(), game.shake(), game.shakes], [true, true, false, 0]);
  run(game, 3);
  assert.equal(game.over, false);
  for (const { body, kind } of game.papers.values()) assert.ok(body.position.y < HEIGHT - KINDS[kind]!.radius + 4 && body.position.x > 0 && body.position.x < WIDTH);
});

test('同じところに落とし続けると、いつか終わる', () => {
  const game = new Game(seeded(7));
  let drops = 0;
  for (let i = 0; i < 60 * 600 && !game.over; i++) { if (game.drop(60)) drops++; game.step(); }
  assert.equal(game.over, true);
  assert.ok(drops > 8, `${drops} 回で終わった`);
  assert.equal(game.drop(200), false);
  assert.ok(game.score > 0);
});
