import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { excuse, fixAll, inspect, prose, score, sections, slopify } from '../src/core.ts';
import { extra, RULES } from '../src/rules.ts';

const words = (text: string, language?: string): string[] => inspect(text, language).map((hit) => hit.word);

test('見つけて、直す', () => {
  for (const [before, after] of [
    ['念のため、確認させていただきます。以上です。', '確認します。'],
    ['たぶん、動くことが確認できると言えるでしょう。', '動くことが確認できるです。'],
    ['設定することができますね。', '設定できます。'],
    ['なお、念のため、たぶん雨。', '雨。'],
    ["It's worth noting that we leverage a seamless API.", 'we use a API.'],
    ['雨が降った。', '雨が降った。'],
  ] as const) assert.equal(fixAll(before).text, after);
  assert.equal(inspect('堅牢な設計')[0]!.fix, null, '考えないと直せないもの');
});

test('コードの中は見ない', () => {
  assert.deepEqual(words('`たぶん`\n```\nたぶん\n``\n~~~\n```\n[話](たぶん) https://example.com/たぶん <!-- たぶん -->'), []);
  assert.deepEqual(words('````\n```\nたぶん\n````\nたぶん'), ['たぶん']);
  assert.deepEqual(words('```\nたぶん（閉じていない）'), []);
  assert.deepEqual(words('`` a`たぶん `` たぶん'), ['たぶん']);
});

test('プログラムでは、コメントだけを見る', () => {
  assert.deepEqual(words('const a = "// たぶん"; // 念のため\n/* なお、\n */ `たぶん`', 'typescript'), ['念のため', 'なお、']);
  assert.deepEqual(words(`fn a<'a>(x: &'a str) { let c = '"'; } // たぶん`, 'rust'), ['たぶん']);
  assert.deepEqual(words('"""たぶん"""\nx = "# たぶん" # 一応', 'python'), ['一応']);
  assert.deepEqual(words('直した、たぶん\n# たぶん', 'git-commit'), ['たぶん']);
  assert.deepEqual(words('echo "$#" a#たぶん # 一応', 'shellscript'), ['一応']);
  assert.deepEqual(words('たぶん', 'plaintext'), ['たぶん']);
});

test('わざと書いたところは、見のがす', () => {
  const words = (text: string, language?: string) => inspect(text, language).map(({ word }) => word);
  assert.equal(words('たぶん<!-- slop-ok -->\nたぶん').length, 1);
  assert.deepEqual(words('<!-- slop-ok-next -->\nたぶん\nたぶん'), ['たぶん']);
  assert.equal(words('// たぶん slop-ok\n// たぶん', 'typescript').length, 1);
  assert.equal(words('たぶん\n<!-- slop-ok-next -->').length, 1);
  assert.equal(words('slop-okay たぶん').length, 1);
  assert.equal(fixAll('たぶん<!-- slop-ok -->').count, 0);
});

test('わざと書いた、と印を付けると、見のがす', () => {
  for (const [text, language, after] of [
    ['たぶん。\r\n雨', 'markdown', 'たぶん。 <!-- slop-ok -->\r\n雨'],
    ['a(/* たぶん */);', 'typescript', 'a(/* たぶん  slop-ok */);'],
    ['/* たぶん\n */', 'typescript', '/* たぶん slop-ok\n */'],
    ['x = 1 # たぶん', 'python', 'x = 1 # たぶん slop-ok'],
  ] as const) {
    const { at, mark } = excuse(text, language, inspect(text, language)[0]!)!;
    const marked = text.slice(0, at) + mark + text.slice(at);
    assert.equal(marked, after);
    assert.equal(inspect(marked, language).length, 0);
  }
  assert.equal(excuse('たぶん', 'plaintext', inspect('たぶん', 'plaintext')[0]!), null, '文章に、印が残ってしまう');
});

test('見出しごとの点数', () => {
  const text = 'たぶん\n# 雨\n晴れ。\n```\n# たぶん\n```\n## 風\n堅牢です。一応。\n';
  assert.deepEqual(sections(text, inspect(text)).map(({ from, hits }) => [text.slice(from, from + 4), hits.length]), [['# 雨\n', 0], ['## 風', 2]]);
});

test('スロップにして、直すと、もとに戻る', () => {
  const text = '# 天気\n\n雨が降った。傘を用意します。\n\n- 風が吹いた。\n- `a。` を確認しました。\n\n```\n雨が降った。\n```\n\nおわり。\n';
  const slop = slopify(text);
  assert.ok(slop.includes('念のため、雨が降った。なお、傘を用意させていただきます。'), slop);
  assert.ok(slop.includes('# 天気\n') && slop.includes('```\n雨が降った。\n```') && slop.endsWith('いかがでしたか。\n'), slop);
  assert.ok(inspect(slop).length > 6);
  assert.equal(fixAll(slop).text, text);
  assert.equal(slopify('const a = 1;', 'typescript'), 'const a = 1;');
});

test('設定', () => {
  assert.deepEqual(inspect('たぶん、一応', 'markdown', { allow: ['たぶん'] }).map((h) => h.word), ['一応']);
  const own = extra({ 利活用: '$&利用', 'a.b': 'c', ' ': 'x' });
  assert.equal(fixAll('利活用 a.b axb', 'markdown', { words: own }).text, '$&利用 c axb');
});

test('点数', () => {
  const points = (text: string): number => score(text, 'markdown', inspect(text));
  assert.equal(points(''), 0);
  assert.ok(points('たぶん') < 50 && points('たぶん'.repeat(50)) === 100);
});

test('でたらめな文章でも、場所は重ならず、直せば減る', () => {
  let seed = 2687;
  const roll = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2 ** 31, Math.floor(seed / 65536) % n);
  const parts = ['念のため、', 'たぶん', 'です', 'ますね。', '`', '```', '\n', '"', "'", '//', '#', '/*', '*/', 'することができます', 'と言えるでしょう', '🚀✨', 'あ', '\\', '以上です。', 'robust ', '$1'];
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: roll(15) }, () => parts[roll(parts.length)]).join('');
    const language = ['markdown', 'typescript', 'python', 'rust', 'plaintext', 'git-commit', 'yaml'][roll(7)]!;
    for (const list of [prose(text, language), inspect(text, language).map((h): [number, number] => [h.from, h.to])]) {
      list.forEach(([from, to], n) => assert.ok(from < to && to <= text.length && from >= (list[n - 1]?.[1] ?? 0), JSON.stringify(text)));
    }
    const fixed = fixAll(text, language);
    assert.ok(inspect(fixed.text, language).every((hit) => hit.fix === null) || fixed.count > 9, JSON.stringify([text, fixed.text]));
  }
});

test('決まりと、package.json が合っている', () => {
  assert.ok(RULES.every((rule) => rule.pattern.global && rule.pattern.unicode && !rule.pattern.test('')));
  const pack = JSON.parse(readFileSync('package.json', 'utf8'));
  const source = readFileSync('src/extension.ts', 'utf8');
  for (const { command } of pack.contributes.commands) assert.ok(source.includes(`'${command}'`), command);
  for (const key of Object.keys(pack.contributes.configuration.properties)) assert.ok(source.includes(`'${key.replace('slop.', '')}'`), key);
});
