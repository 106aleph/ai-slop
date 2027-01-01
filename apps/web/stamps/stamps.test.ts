import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collected, floorsOf, next, rank, tilt, when } from './card.ts';

const floors = floorsOf(readFileSync(new URL('../index/index.html', import.meta.url), 'utf8'), 'stamps.html');

test('入口にある階が、自分以外、全部台紙にある', () => {
  assert.ok(floors.length >= 11);
  for (const [i, { floor }] of floors.entries()) assert.ok(i === 0 || floor > floors[i - 1]!.floor);
  assert.ok(!floors.some(({ page }) => page === 'stamps.html'));
});

test('次に連れていくのは、まだの階だけ', () => {
  const done = floors.slice(0, -2).map(({ page }) => ({ page, at: 1 }));
  assert.deepEqual([0, 0.5, 0.99].map((n) => next(floors, done, () => n)!.page), [floors.at(-2)!.page, floors.at(-1)!.page, floors.at(-1)!.page]);
  assert.equal(next(floors, floors.map(({ page }) => ({ page, at: 1 }))), null);
});

test('もうない階の印は数えず、そろうと分かる', () => {
  assert.equal(collected(floors, [{ page: 'ない.html', at: 1 }, { page: floors[0]!.page, at: 1 }]), 1);
  assert.equal(rank(collected(floors, floors.map(({ page }) => ({ page, at: 1 }))), floors.length), '全部の階を回りました');
  assert.equal(rank(0, 11), 'まだ 1 つも押していません');
});

test('日付は皇紀で、傾きは読める範囲', () => {
  assert.equal(when(Date.parse('2026-12-31T15:00:00Z')), '2687.1.1');
  for (const { page } of floors) assert.ok(Math.abs(tilt(page)) <= 13);
});
