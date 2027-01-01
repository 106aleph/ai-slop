// 画面を、1 枚の HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8').trim();
const parts = { style: read('style.css'), worker: read('worker.js'), main: read('main.js'), wasm: readFileSync(at('../_build/slopshogi.wasm')).toString('base64') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
