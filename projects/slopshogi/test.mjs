// 組み立てたものを、外から使ってみる
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const run = (args, input = '') => execFileSync(at('_build/slopshogi'), args, { input, encoding: 'utf8' });
const load = async () => {
  let time = 0;
  const { instance: { exports: game } } = await WebAssembly.instantiate(readFileSync(at('_build/slopshogi.wasm')), { env: { now: () => time += 0.5 } });
  const setup = (text) => { const bytes = new TextEncoder().encode(text); new Uint8Array(game.memory.buffer, game.textAt(), 512).set(bytes); return game.setup(bytes.length); };
  const sfen = () => { const size = game.sfen(); return new TextDecoder().decode(new Uint8Array(game.memory.buffer, game.textAt(), size)); };
  return { game, setup, sfen };
};

test('USI: 名乗って、指して、詰んでいたら投げる', () => {
  const said = run(['usi'], 'usi\nisready\nposition startpos moves 7g7f 3c3d\ngo byoyomi 300\nposition sfen 4k4/4G4/4P4/9/9/9/9/9/4K4 w - 2\ngo byoyomi 300\nposition sfen こわれている\nquit\n');
  assert.match(said, /^usiok$/m);
  assert.match(said, /^readyok$/m);
  assert.match(said, /^bestmove [1-9][a-i][1-9][a-i]\+?$/m);
  assert.match(said, /^bestmove resign$/m);
  assert.match(said, /読めない局面です/);
});

test('詰将棋: 同じ種から同じ問題ができて、解ける', async () => {
  const problems = run(['tsume', '5', '3', '7']).trim().split('\n');
  assert.equal(problems.length, 3);
  assert.deepEqual(run(['tsume', '5', '3', '7']).trim().split('\n'), problems);
  const { game, setup } = await load();
  for (const problem of problems) {
    assert.ok(setup(problem), problem);
    for (let left = 5; left > 0; left -= 2) {
      assert.ok(game.mates(left));
      assert.ok(game.play(game.answer(left)));
      assert.ok(game.checked(), '攻める手は、いつも王手');
      if (left > 1) assert.ok(game.play(game.resist(left)));
    }
    assert.equal(game.state(), 1, '最後は詰んでいる');
  }
});

test('待ったをすると、そっくり前の局面に戻る。指せない手は断る', async () => {
  const { game, setup, sfen } = await load();
  const start = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -';
  assert.ok(setup(start));
  for (let i = 0; i < 30; i++) assert.ok(game.play(game.think(50, 2, 300)));
  for (let i = 0; i < 40; i++) game.undo();
  assert.equal(sfen(), start);
  assert.ok(!game.play(0));
  assert.ok(!game.play(4294967295));
  assert.ok(!setup('9/9/9'));
});

test('よく読むほうが、たぶん指せるほうに勝つ', async () => {
  const { game, setup } = await load();
  let wins = 0;
  for (const strong of [0, 1]) {
    setup('lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -');
    game.plant(strong + 1);
    while (game.state() === 0 && game.count() < 300) game.play(game.side() === strong ? game.think(200, 4, 0) : game.think(50, 1, 500));
    if (game.state() === 1 && game.side() !== strong) wins++;
  }
  assert.equal(wins, 2);
});

test('画面: 1 枚にまとまっていて、外のものを読みに行かない', () => {
  const page = readFileSync(at('dist/index.html'), 'utf8');
  assert.doesNotMatch(page, /\/\*(style|worker|main|wasm)\*\/|https?:/);
});
