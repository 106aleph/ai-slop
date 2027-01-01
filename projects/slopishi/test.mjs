import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, theorem, total } from './_build/ishi.mjs';

// 必勝法を知らない、しらみつぶしの判定
const known = new Map();
const moves = (piles) => piles.flatMap((n, k) => Array.from({ length: n }, (_, left) => piles.with(k, left)));
function wins(piles) {
  const key = piles.toSorted((a, b) => a - b).join(); if (!known.has(key)) known.set(key, moves(piles).some((next) => !wins(next)));
  return known.get(key);
}
const all = []; for (let a = 0; a <= 7; a++) for (let b = a; b <= 7; b++) for (let c = b; c <= 7; c++) all.push([a, b, c]);
all.push([1, 3, 5, 7], [7, 7, 7, 7], [2, 2, 3, 3], [1, 1, 1, 2], [4, 1, 6, 2], [5, 0, 0, 5]);

test('証明つきの判定が、しらみつぶしと全部合う', () => { for (const piles of all) assert.equal(theorem(piles), wins(piles), String(piles)); });

test('機械の手は、きまりどおりの 1 手で、相手を負けの形にする', () => {
  for (const piles of all) {
    const next = answer(piles);
    if (!next) { assert.equal(wins(piles), false); continue; }
    const changed = piles.map((n, k) => n - next[k]).filter(Boolean);
    assert.equal(changed.length, 1, String(piles)); assert.ok(changed[0] > 0); assert.equal(wins(next), false); assert.equal(total(next), 0);
  }
});

test('大きい山でも、でたらめな相手に 1 回も負けない', () => {
  let seed = 7; const dice = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let game = 0; game < 200; game++) {
    let piles = Array.from({ length: 2 + dice(4) }, () => 1 + dice(15)); if (!total(piles)) continue;
    for (;;) { piles = answer(piles); assert.ok(piles); const list = moves(piles); if (!list.length) break; piles = list[dice(list.length)]; assert.ok(piles.some(Boolean), '最後の 1 個を取られた'); }
  }
  assert.throws(() => answer([16]), RangeError); assert.throws(() => answer([-1]), RangeError); assert.throws(() => answer([1.5]), RangeError);
});
