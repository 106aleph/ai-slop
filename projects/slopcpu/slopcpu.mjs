#!/usr/bin/env node
// 端末で使うほう。命令を数にして、部品を 1 つずつ動かす
import { readFileSync, writeFileSync } from 'node:fs';
import { assemble, explain, Mistake } from './src/words.js';
import { machine } from './src/machine.js';

const [, , order, file, more] = process.argv;
if (!['run', 'hex', 'list'].includes(order) || !file) { console.log('使い方:\n  slopcpu.mjs run 命令.txt [拍の数]   動かす\n  slopcpu.mjs list 命令.txt          数にして、並べて見る\n  slopcpu.mjs hex 命令.txt 出力       Verilog で読める形にする'); process.exit(order ? 2 : 0); }
try {
  const made = assemble(readFileSync(file, 'utf8'));
  const hex = (numbers, width) => `${[...numbers].map((one) => one.toString(16).padStart(width, '0')).join('\n')}\n`;
  if (order === 'hex') {
    writeFileSync(`${more}.rom`, hex(Uint16Array.from({ length: 256 }, (_, i) => made.rom[i] ?? 0xf000), 4));
    writeFileSync(`${more}.ram`, hex(made.ram, 2));
  } else if (order === 'list') for (const [i, code] of made.rom.entries()) console.log(`${String(i).padStart(3)}  ${code.toString(2).padStart(16, '0')}  ${explain(code)}`);
  else {
    const one = machine(JSON.parse(readFileSync(new URL('_build/netlist.json', import.meta.url), 'utf8')));
    one.load(made);
    let lamp = 0;
    for (let i = 0; i < Number(more ?? 20000) && !one.see('stopped'); i++) { one.beat(); if (one.see('lamp') !== lamp) { lamp = one.see('lamp'); console.log(lamp); } }
    for (let y = 0; y < 16; y++) console.log([0, 1].map((x) => one.ram[224 + y * 2 + x].toString(2).padStart(8, '0')).join('').replace(/0/g, '・').replace(/1/g, '●'));
    console.log(`${one.see('stopped') ? '止まりました' : 'まだ動いています'}（${one.beats} 拍）`);
  }
} catch (error) { if (!(error instanceof Mistake)) throw error; console.error(`${file}:${error.line}: ${error.message}`); process.exit(1); }
