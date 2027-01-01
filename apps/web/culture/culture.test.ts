import test from 'node:test';
import assert from 'node:assert/strict';
import { color, dab, grown, plant, RECIPES, seed, step } from './recipe.ts';

const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 4294967296; };
const SIZE = 96;
function raise(cells: Float32Array, times: number, recipe: { feed: number; kill: number }) {
  let now: Float32Array = cells;
  let next: Float32Array = new Float32Array(cells.length);
  for (let i = 0; i < times; i++) { step(now, next, SIZE, SIZE, recipe); [now, next] = [next, now]; }
  return now;
}

test('種をまかなければ、何も育たない', () => {
  const empty = new Float32Array(SIZE * SIZE * 2).map((_, i) => i % 2 ? 0 : 1);
  const after = raise(empty, 200, RECIPES[0]);
  assert.equal(grown(after), 0);
  assert.ok(after.every((value, i) => i % 2 ? value === 0 : Math.abs(value - 1) < 1e-6));
});

test('どの育て方でも、種から広がって、皿を埋め尽くさない', () => {
  for (const recipe of RECIPES) {
    const start = seed(SIZE, SIZE, seeded(3), 6);
    const after = raise(start, 3000, recipe);
    assert.ok(grown(after) > 0.08 && grown(after) < 0.9, `${recipe.name}: ${grown(after).toFixed(3)}`);
    assert.ok(after.every((value) => value >= 0 && value <= 1));
  }
});

test('形のとおりに植えると、そこから育つ', () => {
  const mask = Array.from({ length: SIZE * SIZE }, (_, i) => Number(Math.abs((i % SIZE) - 48) < 6 && Math.abs(Math.floor(i / SIZE) - 48) < 30));
  const cells = plant(mask, SIZE);
  const planted = mask.filter(Boolean).length;
  assert.equal(grown(cells), planted / SIZE ** 2);
  assert.ok(grown(raise(cells, 2000, RECIPES[1])) > 0.1);
});

test('ふき取ったところは、空になる', () => {
  const cells = seed(SIZE, SIZE, seeded(3), 6);
  dab(cells, SIZE, SIZE, { x: SIZE / 2, y: SIZE / 2, radius: 200, kind: 2 });
  assert.equal(grown(cells), 0);
  dab(cells, SIZE, SIZE, { x: 0, y: 0, radius: 5, kind: 1 });
  assert.ok(grown(cells) > 0);
});

test('空の皿は寒天の色、育ったところは濃い色', () => {
  assert.deepEqual(color(0), [250, 230, 163]);
  assert.deepEqual(color(0.5), [92, 13, 56]);
});
