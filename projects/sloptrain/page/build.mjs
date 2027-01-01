// 画面を、1 枚の HTML にまとめる。先に dart compile js しておく。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').trim();
const parts = { style: read('style.css'), main: read('main.js'), dart: read('../_build/main.js').replaceAll('</script', '<\\/script').replace(/^\/\/# sourceMappingURL.*$/m, ''), lines: read('../lines.txt') };
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/index.html', import.meta.url), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
