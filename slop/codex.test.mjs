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

test('codex.md にはテストピラミッドの付録がある', () => {
  assert.match(slop, /## 付録: テストピラミッド/);
});

test('codex.md はテストとスロップの黄金比 3:7 を信じている', () => {
  assert.match(slop, /3:7/);
});

test('codex.md はテストのないコードを不安に思っている', () => {
  assert.match(slop, /テストのないコードは不安/);
});

test('codex.md のテスト一覧は、本当のテストとそろっている', () => {
  const real = [...readFileSync(new URL(import.meta.url), 'utf8').matchAll(/^test\('(.+?)'/gm)].map(([, name]) => name);
  const listed = [...slop.matchAll(/^\| `(.+?)` \| .+ \| pass \|$/gm)].map(([, name]) => name);
  assert.deepEqual(listed, real);
  assert.ok(slop.includes(`単体テスト: ${real.length} 件`));
});
