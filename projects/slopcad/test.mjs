// できた形を、公式や、辺のつながりで確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { closed, make } from './_build/js/Main.js';
import { stl } from './src/stl.js';

const near = (text, want, part = 0.02, fine = 64) => { const made = make(text, fine); assert.equal(made.why, '', text); assert.ok(closed(made.points, made.faces), `${text} に穴がある`); assert.ok(Math.abs(made.volume / want - 1) < part, `${text}: ${made.volume} と ${want}`); return made; };

test('もとの形の大きさが、公式と合う', () => {
  near('球 10', 4 / 3 * Math.PI * 1000);
  near('箱 10 20 30', 6000);
  near('円柱 5 20', Math.PI * 500);
  near('円すい 10 5 20', Math.PI * 20 / 3 * (100 + 50 + 25));
  near('円すい 10 0 20', Math.PI * 2000 / 3);
  near('輪 20 5', 2 * Math.PI ** 2 * 20 * 25);
});

test('動かしても、回しても、ねじっても、量は変わらない', () => {
  near('箱 10 20 30 |> 動かす 100 -50 7', 6000);
  near('箱 10 20 30 |> 回す 30 40 50', 6000);
  near('箱 10 20 30 |> ねじる 6', 6000, 0.03);
  near('箱 10 20 30 |> 大きく 2', 48000);
});

test('足す、引く、重なりの量が合う', () => {
  near('箱 10 10 10 |> 足す (箱 10 10 10 |> 動かす 5 0 0)', 1500);
  near('箱 10 10 10 |> 引く (箱 10 10 10 |> 動かす 5 0 0)', 500);
  near('箱 10 10 10 |> 重なり (箱 10 10 10 |> 動かす 5 0 0)', 500);
  near('箱 20 20 20 |> くり抜く 2', 8000 - 16 ** 3, 0.03);
  near('球 4 |> ぐるり 6 20', 6 * 4 / 3 * Math.PI * 64);
});

test('式と名前と、行をまたぐ書き方が読める', () => {
  const made = near('// 覚え書き\n幅 = (2 + 3) * 4 / 2\n土台 = 箱 幅 幅 幅 // ここも\n土台\n|> 足す (\n箱 １０ 10 10 |> 上へ (-5 + 15)\n)', 2000);
  assert.ok(made.points.length > 100);
});

test('見本は、どれも穴のない形になる。STL の長さも合う', () => {
  for (const name of readdirSync(new URL('models/', import.meta.url))) {
    const made = make(readFileSync(new URL(`models/${name}`, import.meta.url), 'utf8'), 60);
    assert.equal(made.why, '', name);
    assert.ok(closed(made.points, made.faces) && made.volume > 1000, name);
    const bytes = stl(made);
    assert.equal(bytes.length, 84 + new DataView(bytes.buffer).getUint32(80, true) * 50);
  }
});

test('まちがいは、行の番号で教える', () => {
  for (const [text, line] of [['', 1], ['球', 1], ['球 1\nほげ 1', 2], ['球 0', 1], ['(球 1', 1], ['\n\n球 球', 3], ['3 |> 上へ 1', 1], ['球 1 / 0', 1], ['球 1 |> 円柱 1', 1], ['箱 = 球 1', 1], ['球 1.2.3', 1], ['球 1 |> ぐるり 1000 3', 1], ['円すい 0 0 3', 1], ['球 99999', 1]]) {
    const made = make(text, 10);
    assert.ok(made.why && made.line === line, `${text} → ${made.line}: ${made.why}`);
  }
  assert.equal(make('箱 1 1 1 |> 重なり (箱 1 1 1 |> 上へ 9)', 10).faces.length, 0);
});
