// 画面を、1 枚の HTML にまとめる。先に haxe で _build/page.js を作っておく。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').trim();
const parts = { style: read('style.css'), main: read('../_build/page.js') };
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/index.html', import.meta.url), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
