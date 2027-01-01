// 文のファイルを、絵（SVG）にする。使い方: node slopkame.mjs 文.txt 絵.svg
import { readFileSync, writeFileSync } from 'node:fs';
import { load, svg } from './kame.js';

const [, , from, to] = process.argv;
if (!from || !to) { console.error('使い方: node slopkame.mjs 文.txt 絵.svg'); process.exit(2); }
const draw = await load(readFileSync(new URL('_build/kame.wasm', import.meta.url)));
const { lines, said, error } = draw(readFileSync(from, 'utf8'));
for (const number of said) console.log(number);
if (error) { console.error(`${from}:${error.row}: ${error.why}`); process.exit(1); }
writeFileSync(to, svg(lines));
console.log(`${to}（線 ${lines.length} 本）`);
