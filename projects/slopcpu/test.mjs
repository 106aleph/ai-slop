// 部品の回路、Verilog のまま動かしたもの、命令の決まりをそのまま書いたもの。3 つの答えを比べる
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assemble, explain, Mistake } from './src/words.js';
import { machine } from './src/machine.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const net = JSON.parse(readFileSync(at('_build/netlist.json'), 'utf8'));
const program = (name) => readFileSync(at(`programs/${name}.txt`), 'utf8');
let seed = 2687;
const dice = (faces) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 12) % faces; };

/** 命令の決まり。回路を見ないで書いたもの */
function model({ rom, ram }) {
  const one = { rom: new Uint16Array(256).fill(0xf000), ram: Uint8Array.from(ram), r: new Uint8Array(8), pc: 0, lamp: 0, stopped: 0, buttons: 0 };
  one.rom.set(rom);
  one.beat = () => {
    if (one.stopped) return;
    const code = one.rom[one.pc], { r } = one, n = code & 255, d = code >> 9 & 7, a = r[code >> 6 & 7], b = r[code >> 3 & 7], near = code & 63, was = r[d];
    let next = one.pc + 1 & 255;
    switch (code >> 12) {
      case 0: r[d] = [a + b, a - b, a & b, a | b, a ^ b, a << (b & 7), a >> (b & 7), Number(a < b)][code & 7]; break;
      case 1: r[d] = n; break; case 2: r[d] += n; break; case 3: r[d] &= n; break;
      case 4: r[d] = one.ram[a + near & 255]; break; case 5: one.ram[a + near & 255] = was; break;
      case 6: next = n; break; case 7: if (!was) next = n; break; case 8: if (was) next = n; break;
      case 9: r[d] = next; next = n; break; case 10: next = was; break;
      case 11: r[d] = one.buttons; break; case 12: one.lamp = was; break; case 15: one.stopped = 1; return;
    }
    one.pc = next;
  };
  return one;
}

test('でたらめな命令を並べても、回路は決まりどおりに動く', () => {
  const real = machine(net);
  for (let round = 0; round < 40; round++) {
    const made = { rom: Uint16Array.from({ length: 256 }, () => dice(15) << 12 | dice(4096)), ram: Uint8Array.from({ length: 256 }, () => dice(256)) };
    const ideal = model(made);
    real.load(made);
    for (let i = 0; i < 300; i++) {
      real.buttons = ideal.buttons = dice(256); real.look();
      real.beat(); ideal.beat();
      assert.deepEqual([real.see('pc'), real.see('lamp'), real.see('stopped'), ...real.shelves()], [ideal.pc, ideal.lamp, ideal.stopped, ...ideal.r], `${round} 回目の ${i} 拍`);
    }
    assert.deepEqual(real.ram, ideal.ram);
  }
});

test('Verilog のまま動かしても、同じ素数が出る', () => {
  execFileSync(process.execPath, [at('slopcpu.mjs'), 'hex', at('programs/sosuu.txt'), at('_build/sosuu')]);
  const said = execFileSync('vvp', ['-n', at('_build/bench.vvp'), `+rom=${at('_build/sosuu.rom')}`, `+ram=${at('_build/sosuu.ram')}`, '+steps=400000'], { encoding: 'utf8' }).trim().split('\n');
  const primes = Array.from({ length: 254 }, (_, i) => i + 2).filter((n) => !Array.from({ length: n - 2 }, (_, i) => i + 2).some((d) => n % d === 0));
  assert.deepEqual(said.filter((line) => /^\d+$/.test(line)).map(Number).filter(Boolean), primes);
  assert.match(said.join('\n'), /stopped/);
  const real = machine(net), seen = [];
  real.load(assemble(program('sosuu')));
  while (!real.see('stopped') && real.beats < 400000) { real.beat(); if (real.see('lamp') !== (seen.at(-1) ?? 0)) seen.push(real.see('lamp')); }
  assert.deepEqual(seen, primes);
});

test('スロップよけ: 何もしないと終わり、よければ続く', () => {
  const play = (dodge) => {
    const real = machine(net);
    real.load(assemble(program('yoke')));
    while (!real.see('stopped') && real.beats < 60000) { const [me, slop] = real.shelves(); real.buttons = dodge && me === slop ? me > 7 ? 1 : 2 : 0; real.look(); real.beat(); }
    return real;
  };
  assert.ok(play(false).see('stopped'));
  const good = play(true);
  assert.ok(!good.see('stopped') && good.see('lamp') > 20, String(good.see('lamp')));
});

test('見本は、どれも読める。数に直して戻しても、同じ命令になる', () => {
  for (const name of readdirSync(at('programs/'))) {
    const { rom } = assemble(program(name.replace('.txt', '')));
    const again = assemble([...rom].map((code) => explain(code).replace(/(\d+) 番$/, 'n$1')).map((line, i) => `n${i}: ${line}`).join('\n'));
    assert.deepEqual(again.rom, rom, name);
  }
});

test('書きまちがいは、行の番号で教える', () => {
  for (const [text, line] of [['入れる 甲 1\nほげ 甲', 2], ['入れる 子 1', 1], ['入れる 甲 256', 1], ['飛ぶ どこか', 1], ['足す 甲 乙', 1], ['a:\na:', 2], ['読む 甲 乙 64', 1], ['toString 甲', 1]]) {
    assert.throws(() => assemble(text), (error) => error instanceof Mistake && error.line === line, text);
  }
});
