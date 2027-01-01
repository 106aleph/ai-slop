import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { explain, run, SlopError, type Result } from './interpret.ts';
import { parse } from './parser.ts';
import { SAMPLES } from './samples.ts';

function play(source: string, random = () => 0.9, limit = 1e5): { said: string[]; result: Result } {
  const said: string[] = [];
  const running = run(parse(source), random);
  for (let i = 0; i < limit; i++) {
    const next = running.next();
    if (next.done) return { said, result: next.value };
    if (next.value.type === 'say') said.push(next.value.text);
  }
  throw new Error('終わらない');
}
const says = (source: string, expected: string[], random?: () => number) => assert.deepEqual(play(source, random).said, expected);
const fails = (source: string, line: number, message: RegExp) => assert.throws(() => play(source), (error) => error instanceof SlopError && error.line === line && message.test(error.message));
const unreadable = (source: string, line: number, message: RegExp) => {
  try { parse(source); } catch (error) { const told = explain(error, source); assert.match(told.message, message); assert.equal(told.line, line); return; }
  assert.fail('読めてしまった');
};

test('計算は、掛け算と割り算が先', () => {
  says('（1 + 2 × 3）と言う。', ['7']);
  says('（（1＋2）×3）と言う。', ['9']);
  says('（0.1 + 0.2）と言う。', ['0.3']);
  says('（10 - 3 - 2）と言う。', ['5']);
});
test('空白がなくても読める', () => says('卵は3。卵を2減らす。「残り」と卵と「個」と言う。', ['残り1個']));
test('「たぶん」は半分、「念のため」は 2 回、「あとでやる」は最後、「そのうち」はやらない', () => {
  const source = 'あとでやる{「後」と言う。}そのうち{「未定」と言う。}たぶん{「多分」と言う。}念のため{「念」と言う。}';
  says(source, ['念', '念', '後'], () => 0.5);
  says(source, ['多分', '念', '念', '後'], () => 0.49);
  assert.equal(play(source).result.someday, 1);
});
test('「あとでやる」ころには、最初の話を忘れている', () => says('品を（1、2、3）から順に{あとでやる{品と言う。}}', ['3', '3', '3']));
test('一覧から順に取り出したり、数えたり、選んだりできる', () => {
  says('缶は「赤」、「青」、「緑」。品を缶から順に{品と言う。}缶の数と言う。缶の2番目と言う。缶のどれかと言う。', ['赤', '青', '緑', '3', '青', '緑']);
});
test('手順の中で決めたものは、外に漏れない', () => {
  says('手順 足（a、b）{ 和は a + b。 和を返す。 } 和は「外」。 足（1、2）と言う。', ['3']);
  fails('手順 中（）{ 秘密は1。 }\n中（）。\n秘密と言う。', 3, /秘密/);
});
test('ずっと続くものは「やめる」で抜ける。抜けなければ、外から止められる', () => {
  says('数は0。ずっと{数を1増やす。数が3以上なら{やめる。}}数と言う。', ['3']);
  assert.throws(() => play('ずっと { }'), /終わらない/);
});
test('間違いは、行の番号と一緒に言う', () => {
  fails('\n卵と言う。', 2, /卵/);
  fails('（1 ÷ 0）と言う。', 1, /0 では割れません/);
  fails('（「卵」 + 1）と言う。', 1, /数ではありません/);
  fails('やめる。', 1, /やめられません/);
  fails('手順 穴（）{ 穴（）。 }\n穴（）。', 1, /呼びすぎ/);
  says('試す{（1÷0）と言う。}ダメなら{理由と言う。}', ['0 では割れません']);
});
test('書き間違いを、直し方がわかる言葉で言う', () => {
  unreadable('卵は3\n卵と言う。', 1, /「。」を忘れて/);
  unreadable('「卵と言う。', 1, /閉じていません/);
  unreadable('3回 {\n「卵」と言う。\n', 2, /\{ が閉じていません/);
  unreadable('答えは3。', 1, /ひらがなは使えません/);
  unreadable('卵は3。\n！？', 2, /「！？」のところ/);
});
test('さかさま、合計、並べ替え', () => {
  says('「たぶん🎉」のさかさまと言う。', ['🎉んぶた']);
  says('数々は3、10、2。数々の合計と言う。数々の小さい順と言う。数々の大きい順の1番目と言う。数々のさかさまと言う。数々と言う。', ['15', '2、3、10', '10', '2、10、3', '3、10、2']);
  says('（「い」、「あ」、3）の小さい順と言う。', ['3、あ、い']);
  fails('（1、「二」）の合計と言う。', 1, /「二」は数ではありません/);
});
test('聞いて、返事を受け取れる', () => {
  const running = run(parse('年は「年は？」と聞いた返事。（年 + 1）と言う。（「名」と「前は？」）と聞いた返事と言う。'));
  const replies = ['２０', ' スロップ '];
  const heard: string[] = [];
  for (let next = running.next(); !next.done;) {
    if (next.value.type !== 'step') heard.push(next.value.text);
    next = next.value.type === 'ask' ? running.next(replies.shift()) : running.next();
  }
  assert.deepEqual(heard, ['年は？', '21', '名前は？', 'スロップ']);
});
test('見本は全部、最後まで動く', () => {
  for (const [name, source] of SAMPLES) for (const seed of [0, 0.3, 0.6, 0.99]) {
    let n = seed;
    assert.ok(play(source, () => (n = (n * 7.13 + 0.37) % 1)).said.length > 1, name);
  }
  const [, fizz] = SAMPLES.find(([name]) => name === 'FizzBuzz')!;
  assert.equal(play(fizz).said.slice(0, 15).join(' '), '1 2 Fizz 4 Buzz Fizz 7 8 Fizz Buzz 11 Fizz 13 14 FizzBuzz');
  const [, fib] = SAMPLES.find(([name]) => name === 'フィボナッチ')!;
  assert.match(play(fib).said[14]!, /610件/);
});
test('端末からも動く', () => {
  const main = fileURLToPath(new URL('../../language/main.ts', import.meta.url));
  assert.equal(execFileSync('node', [main, '-'], { input: '「端末」と言う。', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }), '端末\n');
  const file = join(mkdtempSync(join(tmpdir(), 'slop-')), 'ask.slop');
  writeFileSync(file, '名前は「誰？」と聞いた返事。「こんにちは、」と名前と言う。');
  assert.equal(execFileSync('node', [main, file], { input: '人間\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }), 'こんにちは、人間\n');
  const bad = spawnSync('node', [main, '-'], { input: '「端末」と言う', encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^1 行目: /);
});
