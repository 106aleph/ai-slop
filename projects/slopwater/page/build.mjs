// 画面と、テスト用の画面を、1 枚ずつの HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8').trim();
const parts = { style: read('style.css'), main: read('main.js'), water: read('../src/water.js').replace('export ', ''), sources: JSON.stringify(Object.fromEntries(readdirSync(at('../src/')).filter((name) => /\.(vert|frag)$/.test(name)).sort().map((name) => [name.split('.')[0], read(`../src/${name}`)]))) };
const fill = (text, all) => `${text.replace(/\/\*(\w+)\*\//g, (_, name) => all[name])}\n`;
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), fill(read('index.html'), parts));
writeFileSync(at('../dist/test.html'), fill(read('index.html'), { ...parts, main: read('../test.js') }));
