// 画面を、1 枚の HTML にまとめる。先に nim js しておく。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').trim();
const parts = { style: read('style.css'), main: read('main.js'), nim: read('../_build/gamen.js').replaceAll('</script', '<\\/script') };
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/index.html', import.meta.url), `${read('index.html').replace(/\/\*(\w+)\*\//g, (all, name) => parts[name] ?? all)}\n`);
