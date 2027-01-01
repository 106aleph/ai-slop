import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { load } from './run.mjs';

const folder = mkdtempSync(join(tmpdir(), 'slopwasm-'));
after(() => rmSync(folder, { recursive: true }));

function build(source) {
  const [from, to] = [join(folder, 'a.slop'), join(folder, 'a.wasm')];
  writeFileSync(from, source);
  const { status, stderr } = spawnSync('_build/slopwasm', [from, to], { encoding: 'utf8' });
  return status === 0 ? { bytes: readFileSync(to) } : { error: stderr };
}
async function exportsOf(source) {
  const { bytes, error } = build(source);
  assert.equal(error, undefined, error);
  let printed = '';
  return { ...(await load(bytes, (text) => (printed += text))), printed: () => printed };
}
/** 関数の中身だけを書いて、答えを見る */
const answer = async (code, type = '整数') => (await exportsOf(`公開 関数 f() -> ${type} { ${code} }`)).f();

test('見本が動く', async () => {
  const primes = await exportsOf(readFileSync('examples/primes.slop', 'utf8'));
  primes.はじめ();
  const all = primes.printed().trim().split('\n').map(Number);
  assert.equal(all.length, 168);
  assert.deepEqual([all[0], all.at(-1)], [2, 997]);
  const queens = await exportsOf(readFileSync('examples/queens.slop', 'utf8'));
  assert.deepEqual([4n, 5n, 6n, 7n, 8n].map((n) => queens.はじめ(n)), [2n, 10n, 4n, 40n, 92n]);
  const fractal = await exportsOf(readFileSync('examples/mandelbrot.slop', 'utf8'));
  fractal.はじめ();
  const lines = fractal.printed().split('\n').slice(0, -1);
  assert.equal(lines.length, 21);
  assert.deepEqual(lines, lines.toReversed(), '上下が同じ形');
});

test('ライフゲームの見本が、ふつうに書いた JavaScript と同じになる', async () => {
  const life = await exportsOf(readFileSync('examples/life.slop', 'utf8'));
  let seed = 2687;
  let board = Array.from({ length: 64 * 32 }, () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % 3 === 0 ? 1 : 0);
  board.forEach((alive, i) => life.置く(BigInt(i % 64), BigInt(Math.floor(i / 64)), BigInt(alive)));
  for (let age = 1; age <= 60; age++) {
    board = board.map((alive, i) => {
      let near = -alive;
      for (const y of [31, 0, 1]) for (const x of [63, 0, 1]) near += board[((Math.floor(i / 64) + y) % 32) * 64 + ((i % 64) + x) % 64];
      return near === 3 || (near === 2 && alive) ? 1 : 0;
    });
    assert.equal(life.進める(), BigInt(board.filter(Boolean).length), `${age} 世代目`);
  }
  assert.ok(board.every((alive, i) => life.見る(BigInt(i % 64), BigInt(Math.floor(i / 64))) === BigInt(alive)));
  const glider = await exportsOf(readFileSync('examples/life.slop', 'utf8'));
  glider.はじめ();
  // グライダーは 4 世代で、ななめに 1 つ進む。100 世代で 25 マス
  const found = glider.printed().split('\n').flatMap((line, y) => [...line].flatMap((mark, x) => mark === '#' ? [`${x},${y}`] : []));
  assert.deepEqual(found, ['26,25', '27,26', '25,27', '26,27', '27,27']);
});

test('計算の順番と、64 ビットの数', async () => {
  assert.equal(await answer('返す 1 + 2 * 3 - 4 / 2;'), 5n);
  assert.equal(await answer('返す 10 - 3 - 2;'), 5n);
  assert.equal(await answer('返す -7 / 2 * 10 + -7 % 2;'), -31n);
  assert.equal(await answer('返す 9223372036854775807 + 1;'), -(2n ** 63n));
  assert.equal(await answer('返す 1 < 2 && !(3 == 4) || 偽;', '真偽'), 1);
  assert.equal(await answer('返す 平方根(2.0);', '小数'), Math.SQRT2);
  assert.equal(await answer('返す 整数(-3.9) + 整数(真);'), -2n);
  assert.equal(await answer('返す （１＋２）＊３;'), 9n);
});

test('抜ける・次へは、もしの中からでも正しい所へ行く', async () => {
  assert.equal(await answer('変数 n = 0; 変数 s = 0; くり返す 真 { n = n + 1; もし n % 2 == 0 { もし 真 { 次へ; } } もし n > 9 { 抜ける; } s = s + n; } 返す s;'), 25n);
  assert.equal(await answer('変数 s = 0; 変数 i = 0; くり返す i < 3 { i = i + 1; くり返す 真 { s = s + i; 抜ける; } もし i == 2 { 次へ; } s = s + 100; } 返す s;'), 206n);
  assert.equal(await answer('変数 a = 1; もし 真 { 変数 a = 2; a = 3; } 返す a;'), 1n, '中の変数は、外に出ない');
});

test('右を見なくてよいときは、見ない', async () => {
  const { f, printed } = await exportsOf('関数 言う() -> 真偽 { 表示(1); 返す 真; } 公開 関数 f() { もし 偽 && 言う() { } もし 真 || 言う() { } もし 真 && 言う() { } }');
  f();
  assert.equal(printed(), '1\n');
});

test('メモリの外は、止まる。切り捨てて別の所を読んだりしない', async () => {
  const { f } = await exportsOf('公開 関数 f(番地: 整数) -> 整数 { メモリ[番地] = 7; 返す メモリ[番地]; }');
  assert.equal(f(0n), 7n);
  assert.equal(f(131071n), 7n);
  for (const bad of [131072n, -1n, 2n ** 29n, 2n ** 32n, 2n ** 61n]) assert.throws(() => f(bad), WebAssembly.RuntimeError);
});

test('まちがいは、場所と理由を言う', () => {
  for (const [code, want] of [
    ['返す 1.5;', /1:\d+: 整数のはずが、小数です/],
    ['返す x;', /変数「x」がありません/],
    ['変数 a = 1; 変数 a = 2; 返す a;', /もうあります/],
    ['もし 真 { 返す 1; }', /何も返さないことがあります/],
    ['抜ける; 返す 1;', /くり返しの中でだけ/],
    ['返す f(1);', /渡すのは 0 個です（1 個あります）/],
    ['返す 1 + 真;', /整数のはずが、真偽です/],
    ['返す 1 +;', /式のはずが、「;」があります/],
    ['返す 1', /「;」のはずが、「}」があります/],
    ['返す 99999999999999999999;', /大きすぎます/],
    ['返す @;', /「@」は使えません/],
    [`返す ${'('.repeat(500)}1${')'.repeat(500)};`, /深すぎます/],
  ]) assert.match(build(`公開 関数 f() -> 整数 { ${code} }`).error ?? '（通ってしまった）', want, code);
});

test('でたらめな式 400 個が、JavaScript の計算と同じになる', async () => {
  let seed = 2687;
  const roll = (n) => (seed = (seed * 1103515245 + 12345) % 2 ** 31, Math.floor(seed / 65536) % n);
  const wrap = (n) => BigInt.asIntN(64, n);
  const make = (depth) => {
    if (!depth || roll(5) === 0) { const n = BigInt(roll(2000) - 1000) * (roll(8) ? 1n : 4611686018427387n); return [n < 0n ? `(${n})` : `${n}`, n]; }
    const [[a, x], [b, y]] = [make(depth - 1), make(depth - 1)];
    const op = ['+', '-', '*', '/', '%', 'もし'][roll(6)];
    if (op === 'もし') return [`(もし ${a} < ${b} { ${a} } でなければ { ${b} })`, x < y ? x : y];
    if ((op === '/' || op === '%') && y === 0n) return [a, x];
    return [`(${a} ${op} ${b})`, wrap({ '+': () => x + y, '-': () => x - y, '*': () => x * y, '/': () => x / y, '%': () => x % y }[op]())];
  };
  const cases = Array.from({ length: 400 }, () => make(4));
  const out = await exportsOf(cases.map(([code], i) => `公開 関数 f${i}() -> 整数 { 返す ${code}; }`).join('\n'));
  cases.forEach(([code, want], i) => assert.equal(out[`f${i}`](), want, code));
});
