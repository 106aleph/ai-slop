import test from 'node:test';
import { fixFor } from './fix.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from './wasm.ts';
import { certificate, judge, paint, toHits } from './judge.ts';

const { binary, glue } = await compile();
const { instantiate } = await import(`data:text/javascript,${encodeURIComponent(glue)}`);
const { examine, places } = await instantiate(await WebAssembly.compile(binary as BufferSource));
const count = (text: string) => { const [letters, sentences, lines, decorated, emoji, repeated, ...kinds] = examine(text); return { letters, sentences, lines, decorated, emoji, repeated, kinds }; };

test('WebAssembly が、文字、文、行、飾りを数える', () => {
  assert.deepEqual(count('# 題\n- 項目\n1. 番号\n| 表 |\n\n本文です。続き！'), { letters: 20, sentences: 6, lines: 5, decorated: 4, emoji: 0, repeated: 0, kinds: [0, 0, 0, 0, 0] });
  assert.equal(count('祝🎉と☀').letters, 4, '絵文字は 1 字と数える');
  assert.equal(count('祝🎉と☀').emoji, 2);
  assert.equal(count('-5 度と 3.14 は飾りではない').decorated, 0);
  assert.deepEqual(count(''), { letters: 0, sentences: 0, lines: 0, decorated: 0, emoji: 0, repeated: 0, kinds: [0, 0, 0, 0, 0] });
});

test('言葉を種類ごとに見つけ、場所が合っている', () => {
  const text = 'たぶん完璧です。申し訳ありません。TODO: 念のため、あとで直すかもしれません。';
  assert.deepEqual(count(text).kinds, [2, 1, 1, 2, 1]);
  assert.deepEqual(toHits(places()).map(({ from, length }) => text.slice(from, from + length)), ['たぶん', '完璧', '申し訳', 'TODO', '念のため', 'あとで', 'かもしれません']);
  assert.equal(paint(text, toHits(places())).map((piece) => piece.text).join(''), text);
});

test('診断書に、点数と、多い言葉と、皇紀の日付が載る', () => {
  const text = 'たぶん完璧です。たぶん、念のためです。';
  const report = judge(examine(text));
  const sheet = certificate(report, toHits(places()).map(({ from, length, kind }) => ({ word: text.slice(from, from + length), kind })), new Date(2027, 0, 1));
  assert.match(sheet, new RegExp(`スロップ度は ${report.score} です`));
  assert.match(sheet, /見つかった言葉: たぶん（2）、完璧（1）、念のため（1）\n/);
  assert.match(sheet, /皇紀 2687 年 1 月 1 日/);
  assert.equal(sheet.match(/^\| .+ \| [A-D] \|$/gm)!.length, report.items.length);
});

test('同じ文を見つける。短い文は数えない', () => {
  assert.equal(count('このファイルは最高です。このファイルは最高です。はい。はい。').repeated, 1);
});

test('長い文章でも壊れない', () => {
  const text = 'たぶん、いい感じです。\n'.repeat(30_000);
  assert.deepEqual(count(text).kinds.slice(0, 2), [30_000, 30_000]);
  assert.equal(toHits(places()).length, 60_000);
});

test('ふつうの文は異常なし、本物のスロップは引っかかる', () => {
  assert.equal(judge(examine('今日は雨が降りました。駅まで歩いて、電車に乗りました。昼はうどんを食べました。')).score, 0);
  assert.equal(judge(examine('')).verdict, '検体がありません');
  const slop = judge(examine(readFileSync(new URL('../../../docs/ROADMAP.md', import.meta.url), 'utf8')));
  assert.ok(slop.score >= 25, `ロードマップが ${slop.score} 点`);
});

test('スロップを消しても、読める文が残る', () => {
  const fixed = (text: string, word: string) => { const from = text.indexOf(word); const fix = fixFor(text, from, from + word.length); return fix && text.slice(0, fix.from) + fix.text + text.slice(fix.to); };
  assert.equal(fixed('たぶん、雨です。', 'たぶん'), '雨です。');
  assert.equal(fixed('おそらく 5 分です。', 'おそらく'), '5 分です。');
  assert.equal(fixed('すぐ終わると思われます。', 'と思われます'), 'すぐ終わる。');
  assert.equal(fixed('実現できたと言えるでしょう。', 'と言えるでしょう'), '実現できた。');
  assert.equal(fixed('これが要点と言えるでしょう。', 'と言えるでしょう'), 'これが要点です。');
  assert.equal(fixed('革新的です。', '革新的'), null);
});
