import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, HEIGHT, KINDS, WIDTH } from './rules.ts';

const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const run = (game: Game, seconds: number) => { for (let i = 0; i < seconds * 60; i++) game.step(); };
const kinds = (game: Game) => [...game.papers.values()].map(({ kind }) => kind).sort();

test('同じ文書がぶつかると、1 つ大きくなって点が入る', () => {
  const game = new Game();
  game.add(0, 200, 400);
  game.add(0, 205, 350);
  run(game, 2);
  assert.deepEqual(kinds(game), [1]);
  assert.equal(game.score, 1);
});

test('違う文書は、くっつかない', () => {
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

test('同じところに落とし続けると、いつか終わる', () => {
  const game = new Game(seeded(7));
  let drops = 0;
  for (let i = 0; i < 60 * 600 && !game.over; i++) { if (game.drop(60)) drops++; game.step(); }
  assert.equal(game.over, true);
  assert.ok(drops > 8, `${drops} 回で終わった`);
  assert.equal(game.drop(200), false);
  assert.ok(game.score > 0);
});
