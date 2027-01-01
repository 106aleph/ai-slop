import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { make, room } from './lib/es6/src/Write.mjs';
import { read } from './lib/es6/src/Read.mjs';
import { extra, fix } from './lib/es6/src/Repair.mjs';
import { size, map, levels } from './lib/es6/src/Plan.mjs';

let seed = 2687;
const dice = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const text = (n) => Array.from({ length: n }, () => 'いかがでしたか念のためabc123🐶'.at(dice(15))).join('').toWellFormed();

test('ほかの道具で作ったものと、1 マスもちがわない', () => {
  for (const { text: words, level, pattern, rows } of JSON.parse(readFileSync(new URL('known.json', import.meta.url)))) {
    const made = make(words, level);
    assert.equal(made.pattern, pattern);
    assert.equal(made.cells.map((on, i) => (on ? '#' : '.') + (i % made.size === made.size - 1 ? '\n' : '')).join('').trim(), rows.join('\n'));
  }
});

test('どの大きさ、どの強さでも、書いたものが読める', () => {
  for (const level of levels) for (let version = 1; version <= 10; version++) {
    const words = 'a'.repeat(room(version, level) - (version < 10 ? 2 : 3));
    const made = make(words, level);
    assert.equal(made.version, version);
    const found = read(made.cells, made.size);
    assert.equal(found.text, words);
    assert.ok(found.blocks.every((one) => one.ok && one.broken === 0));
  }
  for (let k = 0; k < 60; k++) { const words = text(dice(30)); const made = make(words, levels[dice(4)]); if (made) assert.equal(read(made.cells, made.size).text, words); }
});

test('決められた数まで壊しても、直る。1 つ超えると、直らない', () => {
  for (let k = 0; k < 300; k++) {
    const n = 7 + dice(24); const data = Array.from({ length: 5 + dice(100) }, () => dice(256));
    const block = [...data, ...extra(data, n)]; const limit = Math.floor(n / 2);
    const hurt = (count) => { const out = [...block]; const at = new Set(); while (at.size < count) at.add(dice(block.length)); for (const i of at) out[i] ^= 1 + dice(255); return out; };
    const count = dice(limit + 1);
    assert.deepEqual(fix(hurt(count), n), [block, count]);
    const over = fix(hurt(Math.min(block.length, limit + 1)), n);
    // 直せないか、まれに、ほかの正しい並びになる。元には戻らない
    if (over) assert.notDeepEqual(over[0], block);
  }
});

test('強いほど、汚れに耐える', () => {
  const stand = levels.map((level) => {
    let alive = 0;
    for (let k = 0; k < 60; k++) {
      const made = make('念のため、確認しました。', level); const cells = [...made.cells];
      for (let i = 0; i < cells.length * 0.045; i++) { const at = dice(cells.length); cells[at] = !cells[at]; }
      if (read(cells, made.size).text === '念のため、確認しました。') alive++;
    }
    return alive;
  });
  assert.ok(stand[0] < stand[2] && stand[1] < stand[3], String(stand));
});

test('長すぎる文は断る。でたらめなマスでも、落ちない', () => {
  assert.equal(make('あ'.repeat(200), 'L'), undefined);
  assert.ok(make('', 'H'));
  for (let version = 1; version <= 10; version++) {
    const n = size(version);
    assert.equal(map(version).length, n * n);
    for (let k = 0; k < 10; k++) assert.equal(typeof read(Array.from({ length: n * n }, () => dice(2) === 1), n).why, 'string');
  }
});
