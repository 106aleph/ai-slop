// 画面を、1 枚の HTML にまとめる。先に yuki.wasm を作っておく。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (path, form = 'utf8') => readFileSync(new URL(path, import.meta.url), form).trim();
const parts = { style: read('style.css'), main: read('main.js'), wasm: read('../_build/yuki.wasm', 'base64') };
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/index.html', import.meta.url), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
