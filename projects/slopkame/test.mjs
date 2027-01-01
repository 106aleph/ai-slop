import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from './kame.js';

const bytes = readFileSync(new URL('_build/kame.wasm', import.meta.url));
const draw = await load(bytes);
const says = (text, want) => { const { said, error } = draw(text); assert.equal(error, undefined, `${text}: ${error?.why}`); assert.deepEqual(said, want, text); };

test('計算', () => {
  says('2687 660 ひく いう', [2027]);
  says('1 2 たす 3 かける いう  7 2 わる いう  7 3 あまり いう  -7 3 あまり いう', [9, 3.5, 1, 2]);
  says('1 2 いれかえる いう いう  5 おなじもの かける いう  1 2 ひとつ下 いう いう いう', [1, 2, 25, 1, 2, 1]);
  says('3 2 より大きい いう 3 2 より小さい いう 2 2 と同じ いう', [1, 0, 1]);
  says('０．５　２　かける　いう ※ 全角でも読む', [1]);
  says('16 ルート いう', [4]);
});

test('サインは、本物と同じ', async () => {
  const { sin } = (await WebAssembly.instantiate(bytes)).instance.exports;
  for (let d = -1000; d <= 1000; d += 0.7) assert.ok(Math.abs(sin(d) - Math.sin(d * Math.PI / 180)) < 1e-9, String(d));
});

test('くりかえしと、もし', () => {
  says('3 かい なんかいめ いう くりかえす', [1, 2, 3]);
  says('2 かい 2 かい なんかいめ いう くりかえす なんかいめ 10 かける いう くりかえす', [1, 2, 10, 1, 2, 20]);
  says('0 かい 9 いう くりかえす -1 かい 9 いう くりかえす', []);
  says('1 もし 5 いう でなければ 6 いう ここまで 0 もし 5 いう でなければ 6 いう ここまで 0 もし 7 いう ここまで', [5, 6]);
});

test('自分で作った言葉。自分を呼んでもいい', () => {
  says('ことば 二倍 2 かける おわり 21 二倍 いう', [42]);
  says('ことば 階乗 おなじもの 2 より小さい もし すてる 1 でなければ おなじもの 1 ひく 階乗 かける ここまで おわり 10 階乗 いう', [3628800]);
  says('ことば あ 1 いう おわり ことば い あ あ おわり い ことば あ 2 いう おわり い あ', [1, 1, 1, 1, 2]);
  // 前の文で作った言葉は、残らない
  assert.match(draw('二倍').error.why, /まだありません/);
});

test('四角をかくと、元の場所に戻る', () => {
  const { lines, turtle } = draw('4 かい 100 すすむ 90 みぎ くりかえす');
  assert.equal(lines.length, 4);
  assert.deepEqual([...lines[0]].slice(0, 4), [0, 0, 0, -100]);
  assert.ok(Math.hypot(turtle.x, turtle.y) < 1e-9 && turtle.head === 360);
  assert.equal(draw('ペンをあげる 10 すすむ ペンをおろす 10 すすむ').lines.length, 1);
  assert.deepEqual(draw('おぼえる 50 すすむ 30 みぎ もどる').turtle, { x: 0, y: 0, head: 0 });
});

test('まちがいは、場所と理由を教える', () => {
  for (const [text, word, why] of [
    ['10 すすむ\n10 すすめ', 'すすめ', /まだありません/], ['3 かい 1 すすむ', 'かい', /閉じていません/], ['くりかえす', 'くりかえす', /始まり/], ['1 もし くりかえす ここまで', 'くりかえす', /始まり/],
    ['🐢 すすむ', '🐢', /まだ/], ['念のため。 10 すすむ', '念のため。', /まだ/], ['すすむ', 'すすむ', /足りません/], ['1 0 わる', 'わる', /0 では/], ['もどる', 'もどる', /おぼえる/], ['なんかいめ', 'なんかいめ', /間で/],
    ['ことば 5 おわり', '5', /名前/], ['ことば もし おわり', 'もし', /名前/], ['ことば', 'ことば', /名前/], ['ことば あ 1', 'ことば', /閉じて/], ['1 もし ことば あ おわり ここまで', 'ことば', /始まり/],
    ['ことば あ あ おわり あ', 'あ', /深く/], ['99999999999 かい 1 すてる くりかえす', undefined, /終わらない/], ['99999999 かい 1 すすむ くりかえす', 'すすむ', /8 万本/], ['999999 かい 1 くりかえす', '1', /深く/], ['99999 かい おぼえる くりかえす', 'おぼえる', /深く/],
  ]) {
    const { error } = draw(text);
    assert.match(error?.why ?? 'なし', why, text);
    if (word) assert.equal(text.slice(error.start, error.end), word, text);
  }
});

test('どんな文を渡しても、落ちない。次の文も、ちゃんと動く', () => {
  let seed = 2687; const dice = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const words = ['すすむ', 'みぎ', 'かい', 'くりかえす', 'もし', 'でなければ', 'ここまで', 'ことば', 'おわり', 'あ', 'い', '5', '-2.5', 'おなじもの', 'いれかえる', 'おぼえる', 'もどる', 'たす', 'わる', 'いう', '.', '-', '※', '\n', '\0'];
  for (let k = 0; k < 4000; k++) draw(Array.from({ length: dice(40) }, () => words[dice(words.length)]).join(dice(9) ? ' ' : '　'), k);
  for (const long of ['あ'.repeat(30000), '1 '.repeat(32000), '1 もし '.repeat(6000)]) assert.ok(draw(long).error);
  assert.equal(draw('ことば あ おわり '.repeat(2500)).error, undefined);
  says('1 いう', [1]);
});

test('見本が、全部かける', () => {
  for (const name of readdirSync(new URL('works/', import.meta.url))) {
    const { lines, error, left } = draw(readFileSync(new URL(`works/${name}`, import.meta.url), 'utf8'));
    assert.equal(error, undefined, `${name}: ${error?.why}`);
    assert.ok(lines.length >= 4 && left === 0, name);
  }
});
