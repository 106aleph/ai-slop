// 線のファイル（JSON）を、フォントにする。使い方: node slopji.mjs 線.json できるファイル.ttf [名前]
import { readFileSync, writeFileSync } from 'node:fs';
import { curve, load } from './ji.js';

const [, , from, to, name = 'slopji'] = process.argv;
if (!from || !to) { console.error('使い方: node slopji.mjs 線.json できるファイル.ttf [名前]'); process.exit(2); }
const build = await load(readFileSync(new URL('_build/font.wasm', import.meta.url)));
// 太さが書いていない線は、なめらかにつないで、筆の太さを付ける
const drawings = Object.fromEntries(Object.entries(JSON.parse(readFileSync(from, 'utf8'))).map(([char, strokes]) => [char, strokes.map((points) => (points[0].length === 2 ? curve(points) : points))]));
const font = build(name, drawings);
writeFileSync(to, font);
console.log(`${to}（かいた字 ${Object.keys(drawings).length}、${font.length} バイト）`);
