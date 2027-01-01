// 画面を、1 枚の HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8').trim();
const texts = Object.fromEntries(readdirSync(at('../songs/')).sort().map((name) => [name.replace('.txt', ''), read(`../songs/${name}`)]));
const parts = { style: read('style.css'), main: read('main.js'), player: read('../src/player.js').replace(/^export /gm, ''), layout: read('../_build/drum.json'), texts: JSON.stringify(texts), wasm: readFileSync(at('../_build/drum.wasm')).toString('base64') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
