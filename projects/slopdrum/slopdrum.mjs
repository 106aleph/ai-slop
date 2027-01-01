#!/usr/bin/env node
// 楽譜を、音のファイルにする
import { readFileSync, writeFileSync } from 'node:fs';
import { guess, read, record, wav, write } from './src/player.js';

const [, , from, to] = process.argv;
if (!from) { console.log('使い方:\n  slopdrum.mjs 楽譜.txt 音.wav\n  slopdrum.mjs おまかせ 楽譜.txt   楽譜を 1 つ考える'); process.exit(0); }
if (from === 'おまかせ') { const text = write(guess()); if (to) writeFileSync(to, text); else process.stdout.write(text); process.exit(0); }
const near = (name) => readFileSync(new URL(name, import.meta.url));
let song;
try { song = read(readFileSync(from, 'utf8')); } catch (error) { console.error(`${from}: ${error.message}`); process.exit(1); }
const sides = record(near('_build/drum.wasm'), JSON.parse(near('_build/drum.json')), song);
writeFileSync(to ?? 'slopdrum.wav', wav(sides));
console.log(`${(sides[0].length / 44100).toFixed(1)} 秒、いちばん大きいところは ${Math.max(...[0, 1].map((i) => sides[i].reduce((most, one) => Math.max(most, Math.abs(one)), 0))).toFixed(2)}`);
