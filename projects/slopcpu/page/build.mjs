// 画面を、1 枚の HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8').trim();
const script = (path) => read(path).replace(/^export /gm, '');
const texts = Object.fromEntries(readdirSync(at('../programs/')).sort().map((name) => [name.replace('.txt', ''), read(`../programs/${name}`)]));
const parts = { style: read('style.css'), main: read('main.js'), words: script('../src/words.js'), machine: script('../src/machine.js'), netlist: read('../_build/netlist.json'), texts: JSON.stringify(texts) };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
