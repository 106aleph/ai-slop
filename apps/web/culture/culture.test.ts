import test from 'node:test';
import assert from 'node:assert/strict';
import { color, dab, grown, plant, RECIPES, seed, step, type Recipe } from './recipe.ts';

const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 4294967296; };
const SIZE = 96;
function raise(cells: Float32Array, times: number, recipe: Recipe) {
  let now: Float32Array = cells;
  let next: Float32Array = new Float32Array(cells.length);
  for (let i = 0; i < times; i++) { step(now, next, SIZE, SIZE, recipe); [now, next] = [next, now]; }
  return now;
}
/** かたまりの数。育ったところ（kind 1）か、空いたところ（kind 0） */
function lumps(cells: Float32Array, kind: 0 | 1) {
  const left = Array.from({ length: SIZE * SIZE }, (_, i) => Number(cells[i * 2 + 1]! > 0.3) === kind);
  let count = 0;
  for (let i = 0; i < left.length; i++) {
    if (!left[i]) continue;
    count++;
    const stack = [i];
    while (stack.length) {
      const at = stack.pop()!;
      if (!left[at]) continue;
      left[at] = false;
      const [x, y] = [at % SIZE, Math.floor(at / SIZE)];
      stack.push(((y + 1) % SIZE) * SIZE + x, ((y + SIZE - 1) % SIZE) * SIZE + x, y * SIZE + (x + 1) % SIZE, y * SIZE + (x + SIZE - 1) % SIZE);
    }
  }
  return count;
}

test('種をまかなければ、何も育たない', () => {
  assert.ok(raise(new Float32Array(SIZE * SIZE * 2), 200, RECIPES[0]).every((value) => value === 0));
});

test('どの育て方でも、種から広がって、粒や穴の集まりにならない', () => {
  for (const recipe of RECIPES) {
    let cells: Float32Array = seed(SIZE, SIZE, seeded(3));
    let before = grown(cells);
    for (let n = 0; n < 5; n++) {
      cells = raise(cells, 600, recipe);
      assert.ok(grown(cells) >= before * (n ? 1 : 0.5), `${recipe.name}: ${before} → ${grown(cells)}`);
      before = grown(cells);
      assert.ok(lumps(cells, 1) <= 4, `${recipe.name}: 粒 ${lumps(cells, 1)}`);
      assert.ok(lumps(cells, 0) <= 6, `${recipe.name}: 穴 ${lumps(cells, 0)}`);
    }
    assert.ok(before > 0.05, `${recipe.name}: ${before}`);
    assert.ok(cells.every((value, i) => value >= 0 && (i % 2 === 0 || value <= 1)));
  }
});

test('先に育ったところほど、時間がたっている', () => {
  const cells = new Float32Array(SIZE * SIZE * 2);
  dab(cells, SIZE, SIZE, { x: 48, y: 48, radius: 3, kind: 1 });
  const after = raise(cells, 1500, RECIPES[1]);
  const age = (x: number) => after[(48 * SIZE + x) * 2]!;
  assert.ok(age(48) > age(56) && age(56) > age(62));
});

test('形のとおりに植えると、そこから育つ', () => {
  const mask = Array.from({ length: SIZE * SIZE }, (_, i) => Number(Math.abs((i % SIZE) - 48) < 6 && Math.abs(Math.floor(i / SIZE) - 48) < 30));
  const cells = plant(mask, SIZE);
  const planted = mask.filter(Boolean).length / SIZE ** 2;
  assert.equal(grown(cells), planted);
  assert.ok(grown(raise(cells, 1500, RECIPES[1])) > planted * 1.3);
});

test('ふき取ったところは、空になる', () => {
  const cells = seed(SIZE, SIZE, seeded(3));
  dab(cells, SIZE, SIZE, { x: SIZE / 2, y: SIZE / 2, radius: 200, kind: 2 });
  assert.equal(grown(cells), 0);
  dab(cells, SIZE, SIZE, { x: 0, y: 0, radius: 5, kind: 1 });
  assert.ok(grown(cells) > 0);
});

test('空の皿は寒天の色、帯の色は少しずつ変わる', () => {
  assert.deepEqual(color(0, 0, 0.3), [250, 240, 204]);
  for (let age = 0; age < 20; age += 0.01) {
    const [now, next] = [color(age, 1, 0.9), color(age + 0.01, 1, 0.9)];
    assert.ok(now.every((value, i) => Math.abs(value - next[i]!) < 8));
  }
});
