import test from 'node:test';
import assert from 'node:assert/strict';
import { heightOf, inWords, kindOf, KINDS, plan, SIZE } from './plan.ts';

const files = ['README.md', 'docs/ci.svg', 'docs/API.md', 'relay/zero.rs', 'relay/answers/a00.rs', 'relay/answers/a01.rs', 'k8s/slop.yaml', 'package.json', '空'].map((path, i) => ({ path, size: i * i * 900 }));

test('ファイルの数だけ建物が建ち、街からはみ出さず、重ならない', () => {
  const { buildings, blocks } = plan(files);
  assert.equal(buildings.length, files.length);
  assert.deepEqual(blocks.map(({ name }) => name).sort(), ['docs', 'k8s', 'relay', 'relay/answers']);
  for (const [i, a] of buildings.entries()) {
    assert.ok(a.width > 0 && a.depth > 0 && a.height > 0, a.path);
    assert.ok(Math.abs(a.x) + a.width / 2 <= SIZE / 2 + 1e-6 && Math.abs(a.z) + a.depth / 2 <= SIZE / 2 + 1e-6, a.path);
    for (const b of buildings.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 - 1e-6 || Math.abs(a.z - b.z) >= (a.depth + b.depth) / 2 - 1e-6, `${a.path} と ${b.path}`);
    }
  }
});

test('大きいフォルダの隣の小さなファイルも、幅のある建物になる', () => {
  const crowd = ['README.md', 'LICENSE', '空', ...Array.from({ length: 700 }, (_, i) => `bulk/${i % 7}/${i}.txt`)].map((path, i) => ({ path, size: i < 3 ? i * 40 : 90_000 }));
  for (const { path, width, depth } of plan(crowd).buildings) assert.ok(width > 0.01 && depth > 0.01, `${path} ${width}×${depth}`);
});

test('大きいファイルほど高い', () => {
  assert.ok(heightOf(0) > 0);
  assert.ok(heightOf(100) < heightOf(10_000) && heightOf(10_000) < heightOf(1_000_000));
});

test('種類ごとに色が分かれる', () => {
  const kinds = Object.fromEntries([['slop/muse.md', '文章'], ['relay/zero.rs', 'Rust'], ['apps/web/build.ts', 'JavaScript と TypeScript'], ['compose.yaml', '設定'], ['docs/ci.svg', '画面と図'], ['relay/zero.cob', 'ほかの言語']]);
  for (const [path, name] of Object.entries(kinds)) assert.equal(KINDS[kindOf(path)]!.name, name, path);
  assert.equal(inWords(999), '999 バイト');
  assert.equal(inWords(1500), '1.5 KB');
});
