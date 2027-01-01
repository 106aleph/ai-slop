#!/usr/bin/env node
// 文を読んで、STL にする
import { readFileSync, writeFileSync } from 'node:fs';
import { make } from './_build/js/Main.js';
import { stl } from './src/stl.js';

const [, , from, to, fine = '120'] = process.argv;
if (!to || !(Number(fine) >= 8 && Number(fine) <= 400)) { console.log('使い方: slopcad.mjs 文.txt 形.stl [細かさ。8 から 400]'); process.exit(from ? 2 : 0); }
const made = make(readFileSync(from, 'utf8'), Math.round(Number(fine)));
if (made.why) { console.error(`${from}:${made.line}: ${made.why}`); process.exit(1); }
writeFileSync(to, stl(made));
console.log(`三角形 ${made.faces.length / 3} 枚、${(made.volume / 1000).toFixed(1)} 立方センチ`);
