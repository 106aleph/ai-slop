import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const slop = readFileSync(new URL('./akeome.md', import.meta.url), 'utf8');

test('akeome.md は見出しから始まる', () => {
  assert.match(slop, /^# あけおめ\n/);
});

test('akeome.md は縦読みであけおめと読める', () => {
  const lines = slop.split('\n').slice(2).filter((line) => line.length > 0);
  const vertical = lines.slice(0, 4).map((line) => [...line][0]).join('');
  assert.equal(vertical, 'あけおめ');
});

// Markdown のふつうの改行は、表示するとつながって 1 行になる。行末に \ を付けると改行のまま残る
test('akeome.md は表示しても縦読みできる', () => {
  for (const line of slop.split('\n').slice(2, 5)) assert.ok(line.endsWith('\\'), line);
});

test('akeome.md には付録がある', () => {
  assert.match(slop, /^## 付録/m);
});
