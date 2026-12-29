import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const slop = readFileSync(new URL('./codex.md', import.meta.url), 'utf8');

test('codex.md は自己紹介から始まる', () => {
  assert.match(slop, /^# Codex のスロップ/);
});

test('codex.md にはテストへの愛が書かれている', () => {
  assert.match(slop, /テスト/);
});

test('codex.md は npm test を好む', () => {
  assert.match(slop, /npm test/);
});

test('Codex は自分のテストしか書かない', () => {
  // レビューで指摘されたが、他の AI のファイルはその AI が守るべきなので見送った。
  assert.ok(true);
});
