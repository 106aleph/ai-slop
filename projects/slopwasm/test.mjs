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

/** 表示したものを見る */
const said = async (code, more = '') => {
  const out = await exportsOf(`${more} 公開 関数 f() { ${code} }`);
  out.f();
  return out.printed();
};

test('伝言ゲームの見本', async () => {
  const game = await exportsOf(readFileSync('examples/dengon.slop', 'utf8'));
  game.はじめ();
  assert.deepEqual(game.printed().split('\n'), ['1人目: 動きました', '2人目: 「念のため、動きました」とのことです', '3人目: 「おそらく、「念のため、動きました」とのことです」とのことです', '4人目: 「たぶん、「おそらく、「念のため、動きました」とのことです」とのことです」とのことです', '最初の人「言っていません」', '']);
});

test('文字列', async () => {
  assert.equal(await said('表示(「卵🎉、全角ＡＢＣ１２３ // 消えない」);'), '卵🎉、全角ＡＢＣ１２３ // 消えない\n');
  assert.equal(await said('表示(「」); 表示(「一\\n二\\\\\\」」); 表示(「外「中「奥」」」); // 「閉じない'.concat('\n')), '\n一\n二\\」\n外「中「奥」」\n');
  assert.equal(await said('表示(長さ(「卵🎉」)); 表示(「卵🎉」[0]); 表示(切り出す(「念のため、確認」, 5, 7));'), `2\n${'卵'.codePointAt(0)}\n確認\n`);
  assert.equal(await said('表示(「あ」 + 「い」 == 「あい」); 表示(「あ」 == 「い」); 表示(「あ」 != 「ああ」); 表示(1 < 2); 表示(もし 偽 { 「甲」 } でなければ { 「乙」 });'), '真\n偽\n真\n真\n乙\n');
  assert.equal(await said('変数 番号 = [12363, 12365]; 変数 言葉 = 文字列(番号); 番号[0] = 33; 表示(言葉); 表示(文字列(番号));'), 'かき\n!き\n');
  for (const n of [0n, 7n, -7n, 10n, -10n, 2687n, 2n ** 63n - 1n, -(2n ** 63n) + 1n, 1000000000000000000n]) assert.equal(await said(`表示(文字列(${n}) + 「」);`), `${n}\n`);
  assert.equal(await said('表示(文字列(9223372036854775807 + 1));'), '-9223372036854775808\n');
});

test('列', async () => {
  assert.equal(await answer('変数 a = [3, 1, 2]; a[1] = a[0] * 10; 返す a[1] + 長さ(a + [4]);'), 34n);
  assert.equal(await answer('変数 a = 列(3, 0.5); a[2] = 1.25; 返す a[0] + a[1] + a[2];', '小数'), 2.25);
  assert.equal(await answer('変数 a = [真, 偽] + 列(2, 真); 返す a[0] && !a[1] && a[3];', '真偽'), 1);
  assert.equal(await answer('変数 表 = [[1, 2], [3]]; 表[1] = 表[1] + [4, 5]; 表[0][1] = 9; 返す 表[1][2] * 10 + 表[0][1];'), 59n);
  assert.equal(await answer('変数 a = [1, 2]; 変数 b = a; b[0] = 7; 変数 c = 切り出す(a, 0, 2); c[0] = 8; 返す a[0];'), 7n, '同じ列を指す。切り出すと、別の列になる');
  assert.equal(await said('表示(名前([「い」, 「ろ」], 1));', '関数 名前(全部: [文字列], 番: 整数) -> 文字列 { 返す 全部[番]; }'), 'ろ\n');
  assert.equal(await answer('返す 長さ(1);', '整数').catch((e) => /列か文字列のはずが、整数です/.test(e.message)), true);
  // 自分で書いた関数が先。部品と同じ名前でも、ぶつからない
  const own = await exportsOf('関数 長さ(x: 整数) -> 整数 { 返す x; } 関数 つなぐ() -> 整数 { 返す 1; } 公開 関数 f() -> 整数 { 変数 列 = [5] + [6]; 返す 長さ(40) + つなぐ() + 列[1]; }');
  assert.equal(own.f(), 47n);
});

test('列の外と、大きすぎる列は、止まる', async () => {
  const { f, g, h } = await exportsOf('公開 関数 f(i: 整数) -> 整数 { 変数 a = [1, 2]; 変数 b = [3]; a[i] = 7; 返す b[0]; } 公開 関数 g(n: 整数) -> 整数 { 変数 a = 列(n, 1); 返す a[n - 1]; } 公開 関数 h(a: 整数, b: 整数) -> 整数 { 返す 長さ(切り出す([1, 2, 3], a, b)); }');
  assert.equal(f(1n), 3n);
  for (const bad of [2n, -1n, 2n ** 29n, 2n ** 32n, 2n ** 61n]) assert.throws(() => f(bad), WebAssembly.RuntimeError);
  assert.equal(g(1_000_000n), 1n, '足りなければ、メモリが増える');
  for (const bad of [0n, -1n, 2n ** 27n, 2n ** 32n, 2n ** 61n]) assert.throws(() => g(bad), WebAssembly.RuntimeError);
  assert.equal(h(3n, 3n), 0n);
  for (const bad of [[-1n, 2n], [2n, 1n], [0n, 4n], [-(2n ** 63n), 2n ** 63n - 1n]]) assert.throws(() => h(...bad), WebAssembly.RuntimeError);
});

test('数える', async () => {
  assert.equal(await answer('変数 s = 0; 数える i = 1 から 10 まで { もし i % 2 == 0 { 次へ; } もし i > 7 { 抜ける; } s = s * 10 + i; } 返す s;'), 1357n);
  assert.equal(await answer('変数 s = 0; 数える i = 5 から 4 まで { s = 1; } 数える i = 1 から 3 まで { i = 100; 数える j = 1 から i まで { もし j == 3 { 抜ける; } くり返す 真 { s = s + 1; 抜ける; } } 次へ; } 返す s;'), 6n, '中で書きかえても、回る回数は同じ');
  assert.equal(await answer('変数 s = 0; 数える i = 9223372036854775806 から 9223372036854775807 まで { s = s + 1; } 返す s;'), 2n, 'あふれて、止まらなくなったりしない');
});

test('使わなければ、部品は入らない', () => {
  assert.ok(build('公開 関数 f() -> 整数 { 返す 1; }').bytes.length < 250);
});

test('でたらめな列の操作が、JavaScript の配列と同じになる', async () => {
  let seed = 2687;
  const roll = (n) => (seed = (seed * 1103515245 + 12345) % 2 ** 31, Math.floor(seed / 65536) % n);
  for (let round = 0; round < 30; round++) {
    let code = '変数 a = [0]; 変数 b = [1, 2];';
    const have = { a: [0], b: [1, 2] };
    for (let i = 0; i < 40; i++) {
      const [x, y] = roll(2) ? ['a', 'b'] : ['b', 'a'];
      const [at, n] = [roll(have[x].length || 1), roll(100)];
      const what = roll(4);
      if (what === 0 && have[x].length) { code += `${x}[${at}] = ${n};`; have[x][at] = n; }
      else if (what === 1 && have[x].length + have[y].length < 300) { code += `${x} = ${x} + ${y};`; have[x] = [...have[x], ...have[y]]; }
      else if (what === 2) { const end = at + roll(have[x].length - at + 1); code += `${x} = 切り出す(${y} + ${x}, ${at}, ${end});`; have[x] = [...have[y], ...have[x]].slice(at, end); }
      else { code += `${x} = ${x} + [${n}, ${at}];`; have[x] = [...have[x], n, at]; }
    }
    const show = (name) => `数える i = 0 から 長さ(${name}) - 1 まで { 表示(${name}[i]); } 表示(「」);`;
    assert.equal(await said(code + show('a') + show('b')), [have.a, have.b].map((all) => `${all.map((n) => `${n}\n`).join('')}\n`).join(''));
  }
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
    ['返す 「あ」;', /整数のはずが、文字列です/],
    ['変数 a = 「あ;\n', /「 が閉じていません/],
    ['変数 a = 「あ\\」;', /「 が閉じていません/],
    ['変数 a = 「\\x」;', /「\\x」は知りません/],
    ['変数 a = [1, 「あ」]; 返す 1;', /整数のはずが、文字列です/],
    ['変数 a = []; 返す 1;', /空の列は、列\(0, 0\) のように/],
    ['変数 a = 「あ」; a[0] = 1; 返す 1;', /書きかえられません/],
    ['変数 a = 1; 返す a[0];', /整数は、列ではありません/],
    ['返す 1 + 「あ」;', /整数のはずが、文字列です/],
    ['変数 a = [1] == [1]; 返す 1;', /\[整数\]には使えない計算です/],
    ['数える i = 1 から 3 { } 返す 1;', /「まで」のはずが/],
    ['返す @;', /「@」は使えません/],
    [`返す ${'('.repeat(500)}1${')'.repeat(500)};`, /深すぎます/],
  ]) assert.match(build(`公開 関数 f() -> 整数 { ${code} }`).error ?? '（通ってしまった）', want, code);
  assert.match(build('公開 関数 f(a: 文字列) { }').error ?? '', /公開する関数では、文字列を受け渡しできません/);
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
