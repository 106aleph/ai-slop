import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { check, knit } from './machine.js';

const head = 'haba, dan = 6, 4\niro = { "#112233", "#ffffff" }\n';

test('1 目ずつ、色と、表か裏かを聞く', () => {
  const made = knit(`${head}function me(x, y) return x == y and 2 or 1, y == 3 end`);
  assert.deepEqual([...made.yarn], [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
  assert.deepEqual([...made.ura].map((one, k) => one && k).filter(Boolean), [18, 19, 20, 21, 22, 23]);
  // e の絵は、下の行が 1 段め。はみ出したら、くり返す
  assert.deepEqual([...knit(`${head}function me(x, y) return e("#..\\n..#", x, y) == "#" and 2 or 1 end`).yarn].slice(0, 12), [0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0]);
});

test('まちがいは、どこかがわかる', () => {
  assert.throws(() => knit('haba = = 3'), { line: 1 });
  assert.throws(() => knit(`${head}function me(x, y)\n  return x.y\nend`), { line: 4 });
  for (const [text, said] of [[`${head}function me() return 3 end`, /1 段めの 1 目めで、ない色/], [head, /me\(x, y\)/], ['haba, dan = 999, 1', /haba は/], ['haba, dan = 1, 1', /iro/], ['haba, dan = 1, 1 iro = { "赤" }', /1 番め/], ['haba, dan = 1, 1 iro = {}', /1 玉も/], [`${head}while true do end`, /終わりません/], [`${head}function me() while true do end end`, /終わりません/]]) assert.throws(() => knit(text), { message: said });
});

test('ファイルや、外のものには、さわれない', () => { knit(`${head}assert(not (io or os or require or loadfile or dofile or pcall or js))\nfunction me() return 1 end`); });

test('毛糸の長さと、渡り糸を数える', () => {
  const { yarns, longest, wide } = check(knit(`${head}function me(x, y) return (y == 2 and (x == 0 or x == 5)) and 2 or 1 end`));
  assert.deepEqual(yarns.map(({ count }) => count), [22, 2]); assert.deepEqual(longest, { long: 4, row: 3, color: 1 }); assert.ok(Math.abs(wide - 2.727) < 0.01);
});

for (const name of readdirSync(new URL('moyo/', import.meta.url))) test(`${name} は、編める`, () => {
  const text = readFileSync(new URL(`moyo/${name}`, import.meta.url), 'utf8'); assert.match(text, /^-- .+?。/);
  const start = performance.now(); const made = knit(text); assert.ok(performance.now() - start < 2000);
  assert.ok(check(made).yarns.every(({ count }) => count > 0)); assert.ok(check(made).longest.long <= 24, `${check(made).longest.long} 目の渡り糸`);
});
