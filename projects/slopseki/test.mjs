import test from 'node:test';
import assert from 'node:assert/strict';
import { broken, clash, solve } from './_build/Seki/index.js';

const room = { wide: 4, deep: 3 }; const order = (n) => Array.from({ length: n }, (_, k) => k);
const ask = (wishes, people = 12, seats = room, sort = order(seats.wide * seats.deep)) => solve(seats)(wishes)(people)(sort)(20000);
const wish = (kind, mine, yours = mine) => ({ kind, mine, yours });
// 別のやり方で、願いを数え直す
const where = (seat, wide) => [seat % wide, Math.floor(seat / wide)];
const kept = ({ kind, mine, yours }, seats, { wide, deep }) => {
  const [[ax, ay], [bx, by]] = [where(seats[mine], wide), where(seats[yours], wide)]; const gap = Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  return [gap >= 2, ay === by && gap === 1, ay > by, gap >= 3, ax === 0, ay === 0, ax >= wide - 2 && ay >= deep - 2][kind];
};
let seed = 7; const dice = (n) => (seed = (seed * 48271) % 2147483647) % n;

test('どの種類の願いも、かなう', () => { for (let kind = 0; kind < 7; kind++) { const [seats] = ask([wish(kind, 0, 1)]).found; assert.ok(kept(wish(kind, 0, 1), seats, room)); assert.equal(new Set(seats).size, 12); } });

test('でたらめな願い 300 組で、答えが正しい', () => {
  let solved = 0; let gaveUp = 0;
  for (let k = 0; k < 300; k++) {
    const seats = [{ wide: 4, deep: 3 }, { wide: 5, deep: 4 }, { wide: 6, deep: 5 }][k % 3]; const people = seats.wide * seats.deep - dice(4);
    const wishes = Array.from({ length: 3 + dice(9) }, () => { const a = dice(people); return wish(dice(7), a, (a + 1 + dice(people - 1)) % people); });
    const sort = order(seats.wide * seats.deep).sort(() => dice(3) - 1); const { found, left } = ask(wishes, people, seats, sort);
    if (found.length) { solved++; assert.equal(new Set(found[0]).size, people); assert.ok(wishes.every((one) => kept(one, found[0], seats))); assert.deepEqual(broken(seats)(wishes)(found[0]), []); } else if (!left) gaveUp++;
  }
  assert.ok(solved > 100, `${solved} 組`); assert.ok(gaveUp < 15, `${gaveUp} 組は考えきれない`);
});

test('「できない」は、本当にできない', () => {
  // 6 席なら、720 通りを全部ためせる
  const small = { wide: 3, deep: 2 }; const ways = []; const walk = (seats) => { if (seats.length === 6) ways.push(seats); else for (let s = 0; s < 6; s++) if (!seats.includes(s)) walk([...seats, s]); }; walk([]);
  for (let k = 0; k < 200; k++) { const wishes = Array.from({ length: 2 + dice(4) }, () => { const a = dice(6); return wish(dice(7), a, (a + 1 + dice(5)) % 6); }); assert.equal(ask(wishes, 6, small).found.length > 0, ways.some((seats) => wishes.every((one) => kept(one, seats, small)))); }
});

test('ぶつかっている願いだけを、言い当てる', () => {
  const wishes = [wish(4, 5), wish(1, 0, 1), wish(0, 2, 3), wish(0, 1, 0), wish(5, 7)];
  assert.deepEqual(clash(room)(wishes)(12)(order(12))(20000), [1, 3]);
  // 窓ぎわは 3 席しかない
  const crowd = [0, 1, 2, 3].map((who) => wish(4, who)); assert.equal(clash(room)([...crowd, wish(0, 8, 9)])(12)(order(12))(20000).length, 4);
});
