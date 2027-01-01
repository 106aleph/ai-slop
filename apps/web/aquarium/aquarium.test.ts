import test from 'node:test';
import assert from 'node:assert/strict';
import { at, KINDS, kindOf, knock, stock, swim, type Food } from './school.ts';

const tank = { width: 1000, height: 700, floor: 60 };
let n = 1;
const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
const titles = Array.from({ length: 400 }, (_, i) => `${['feat', 'fix(ci)', 'docs', 'test', 'chore', 'いろいろ'][i % 6]}: ${i}`);

test('コミットの種類で、魚が決まる', () => {
  const names = (title: string) => KINDS[kindOf(title)]!.name;
  assert.equal(names('feat(web): 街'), '金魚');
  assert.equal(names('Fix: 直す'), 'フグ');
  assert.equal(names('docs: 書く'), 'イワシ');
  assert.equal(names('ci: 増やす'), 'ナマズ');
  assert.equal(names('Merge pull request #1'), '名前のない魚');
  assert.equal(names(''), '名前のない魚');
});
test('古いコミットほど大きい', () => {
  const fish = stock(['feat: 1', 'feat: 2', 'feat: 3'], tank, random);
  assert.ok(fish[0]!.size > fish[1]!.size && fish[1]!.size > fish[2]!.size);
  assert.ok(Number.isFinite(stock(['feat: 1'], tank, random)[0]!.size));
});
test('400 匹を 30 秒泳がせても、水槽から出ず、止まらない', () => {
  const fish = stock(titles, tank, random);
  for (let i = 0; i < 1800; i++) { swim(fish, [], tank, 1 / 60, random); if (i % 300 === 0) knock(fish, 500, 300); }
  for (const { x, y, vx, vy } of fish) {
    assert.ok(x >= 0 && x <= tank.width && y >= 0 && y <= tank.height - tank.floor, `${x} ${y}`);
    assert.ok(Math.hypot(vx, vy) > 5);
  }
});
test('イワシは群れて、向きがそろう', () => {
  const fish = stock(Array.from({ length: 60 }, () => 'docs: 書く'), tank, random);
  const order = () => { const near = fish.flatMap((a) => fish.filter((b) => a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 60).map((b) => (a.vx * b.vx + a.vy * b.vy) / (Math.hypot(a.vx, a.vy) * Math.hypot(b.vx, b.vy)))); return near.reduce((sum, x) => sum + x, 0) / near.length; };
  for (let i = 0; i < 1200; i++) swim(fish, [], tank, 1 / 60, random);
  assert.ok(order() > 0.6, String(order()));
});
test('エサは 1 つずつ食べられて、なくなる', () => {
  const fish = stock(titles.slice(0, 100), tank, random);
  const food: Food[] = Array.from({ length: 12 }, (_, i) => ({ x: 300 + i * 30, y: 300 }));
  let eaten = 0;
  for (let i = 0; i < 1200 && food.length; i++) eaten += swim(fish, food, tank, 1 / 60, random);
  assert.equal(food.length, 0);
  assert.equal(eaten, 12);
});
test('たたくと、近くの魚だけが逃げる。つつくと、そこの魚が選ばれる', () => {
  const fish = stock(['fix: 1', 'fix: 2'], tank, random);
  Object.assign(fish[0]!, { x: 100, y: 100 });
  Object.assign(fish[1]!, { x: 900, y: 500 });
  assert.equal(at(fish, 104, 98), 0);
  assert.equal(at(fish, 500, 300), -1);
  assert.equal(knock(fish, 120, 100), 1);
  assert.ok(fish[0]!.scared && fish[0]!.vx < 0 && !fish[1]!.scared);
});
