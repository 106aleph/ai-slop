import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { curve, load, tidy } from './ji.js';

const build = await load(readFileSync(new URL('_build/font.wasm', import.meta.url)));
const line = [[[0.2, 0.2, 0.1], [0.8, 0.8, 0.04]]];

// 仕様書のとおりに、自分で読み直す
function open(font) {
  const view = new DataView(font.buffer); const tables = {};
  for (let k = 0; k < view.getUint16(4); k++) { const at = 12 + k * 16; tables[String.fromCharCode(...font.slice(at, at + 4))] = { sum: view.getUint32(at + 4), at: view.getUint32(at + 8), size: view.getUint32(at + 12) }; }
  const cmap = new Map(); const sub = tables.cmap.at + view.getUint32(tables.cmap.at + 8);
  for (let k = 0; k < view.getUint32(sub + 12); k++) cmap.set(String.fromCodePoint(view.getUint32(sub + 16 + k * 12)), view.getUint32(sub + 24 + k * 12));
  const glyph = (char) => { const at = tables.loca.at + cmap.get(char) * 4; const [from, to] = [view.getUint32(at), view.getUint32(at + 4)]; const g = tables.glyf.at + from; return { size: to - from, contours: to > from ? view.getInt16(g) : 0, box: [2, 4, 6, 8].map((k) => (to > from ? view.getInt16(g + k) : 0)) }; };
  return { view, tables, cmap, glyph, count: view.getUint16(tables.maxp.at + 4) };
}
const sum = (view, from, size) => { let total = 0; for (let k = 0; k < size; k += 4) total = (total + view.getUint32(from + k)) >>> 0; return total; };

test('表が全部そろっていて、確かめの数が合う', () => {
  const font = build('テスト', { あ: line, A: line }); const { view, tables } = open(font);
  assert.deepEqual(Object.keys(tables), ['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']);
  for (const [name, { at, size, sum: want }] of Object.entries(tables)) {
    assert.equal(at % 4, 0); assert.ok(at + size <= font.length, name);
    if (name !== 'head') assert.equal(sum(view, at, size), want, name);
  }
  assert.equal(sum(view, 0, font.length), 0xb1b0afba);
  assert.ok(new TextDecoder('utf-16be').decode(font.slice(tables.name.at, tables.name.at + tables.name.size)).includes('テスト'));
});

test('線のあるところに、形がある', () => {
  const { glyph } = open(build('a', { あ: line }));
  // 太さ 0.1 の丸から、太さ 0.04 の丸まで。上は 880、下は 80
  const [left, bottom, right, top] = glyph('あ').box;
  assert.ok(Math.abs(left - 150) < 6 && Math.abs(top - 730) < 6 && Math.abs(right - 820) < 6 && Math.abs(bottom - 60) < 6, String([left, bottom, right, top]));
});

test('点々と、丸と、小さい字は、勝手にできる', () => {
  const { cmap, glyph, count } = open(build('a', Object.fromEntries([...'かつはウやガ'].map((c) => [c, line]))));
  for (const char of 'がづばぱヴっゃゥ゛゜ 　') assert.ok(cmap.has(char), char);
  for (const char of 'きぢヵ漢A') assert.ok(!cmap.has(char), char);
  assert.equal(glyph('が').contours, 65535 - 65536); assert.equal(glyph('ガ').contours, 1);
  assert.ok(glyph('っ').box[3] < glyph('つ').box[3]);
  assert.equal(count, new Set(cmap.values()).size + 1);
  assert.deepEqual([...cmap.keys()], [...cmap.keys()].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)));
});

test('見本と、変な線からも作れる。続けて作っても同じ', () => {
  const mihon = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('samples/mihon.json', import.meta.url)))).map(([c, strokes]) => [c, strokes.map((points) => curve(points))]));
  const date = new Date(0); const first = build('見本', mihon, date);
  for (let k = 0; k < 200; k++) build('x', { あ: line });
  assert.deepEqual(build('見本', mihon, date), first);
  for (const strokes of [[], [[[0.5, 0.5, 0.1]]], [[[0, 0, 0], [0, 0, 0], [0, 0, 0.2]]], [[[-9, 9, 5], [9, -9, 0.1]]], Array.from({ length: 300 }, (_, i) => Array.from({ length: 40 }, (_, k) => [Math.sin(i * k), Math.cos(i + k), 0.05]))]) assert.ok(open(build('', { '🐶': strokes })).count >= 3);
});

test('手ぶれをならしても、形はほとんど変わらない', () => {
  const round = Array.from({ length: 200 }, (_, k) => [0.5 + 0.3 * Math.cos(k / 32), 0.5 + 0.3 * Math.sin(k / 32), 0.07]);
  const less = tidy(round);
  assert.ok(less.length < 40);
  for (const [x, y] of less) assert.ok(Math.abs(Math.hypot(x - 0.5, y - 0.5) - 0.3) < 0.004);
});
