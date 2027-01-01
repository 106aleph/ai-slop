import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createIndex, excerpt, split, tokenize } from './engine.ts';

const root = new URL('../../../', import.meta.url);
const sections = ['slop', 'docs'].flatMap((folder) => readdirSync(new URL(folder, root)).filter((name) => name.endsWith('.md'))
  .flatMap((name) => split(`${folder}/${name}`, readFileSync(new URL(`${folder}/${name}`, root), 'utf8'))));
const search = createIndex(sections);

test('日本語は 2 文字ずつ、英数字は単語で切る', () => {
  assert.deepEqual(tokenize('スロップ API ｖ１'), ['スロ', 'ロッ', 'ップ', 'api', 'v1']);
});

test('コードの中の # は見出しにしない', () => {
  assert.deepEqual(split('a.md', '# 本物\n```\n# 偽物\n```\n## 次\n').map(({ heading, line }) => [heading, line]), [['本物', 1], ['次', 5]]);
});

test('小さい見出しは、1 つ上の見出しも覚えている', () => {
  assert.deepEqual(split('a.md', '# 題\n## 2.6.87\n### Added\n## 次\n').map(({ parent, heading }) => [parent, heading]), [['', '題'], ['', '2.6.87'], ['2.6.87', 'Added'], ['', '次']]);
});

test('本物の文書から見つかり、行番号が合っている', () => {
  for (const [query, path] of [['縦読み', 'slop/akeome.md'], ['ティーポット', 'docs/API.md'], ['グラゴル文字', 'slop/cyrillic-communism.md']] as const) {
    const hit = search(query).find((section) => section.path === path);
    assert.ok(hit, `${query} が ${path} から見つかる`);
    const line = readFileSync(new URL(path, root), 'utf8').split('\n')[hit.line - 1]!;
    assert.ok(line.replace(/[`*]/g, '').includes(hit.heading), line);
  }
});

test('空白で区切った言葉は、全部入っているものだけ出す', () => {
  const found = search('スロップ 謝罪');
  assert.ok(found.length > 0);
  for (const { heading, text, path } of found) assert.ok(/スロップ/.test(heading + text + path) && /謝罪/.test(heading + text + path));
  assert.deepEqual(search('絶対に見つからない言葉の列'), []);
  assert.deepEqual(search('  '), []);
  assert.ok(search('謝').length > 0, '1 文字でも探せる');
});

test('頭に - を付けた言葉が入っているものは、出さない', () => {
  const all = search('スロップ', 999);
  const some = search('スロップ -謝罪', 999);
  assert.ok(some.length > 0 && some.length < all.length);
  for (const { heading, text, path } of some) assert.ok(!(heading + text + path).includes('謝罪'));
  assert.equal(some.length + search('スロップ 謝罪', 999).length, all.length);
  assert.deepEqual(search('-謝罪'), [], '避ける言葉だけでは探せない');
  assert.equal(excerpt(all[0]!, 'スロップ -の').some(({ text, hit }) => hit && text === 'の'), false);
});

test('見つかったところに印が付き、記号だけの入力でも壊れない', () => {
  const section = { id: '1', path: 'a.md', parent: '', heading: 'a', line: 1, text: '**なんか** [いい感じ](x) に API(v1) する' };
  assert.deepEqual(excerpt(section, 'いい感じ').filter(({ hit }) => hit), [{ text: 'いい感じ', hit: true }]);
  assert.equal(excerpt(section, 'api(').some(({ hit }) => hit), true);
  assert.deepEqual(search('(*'), []);
});
