// 画面を、1 枚の HTML にまとめる。先に kame.wasm を作っておく。使い方: node page/build.mjs
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
const main = (await build({ entryPoints: [at('main.js')], bundle: true, minify: true, charset: 'utf8', format: 'esm', target: 'es2022', write: false, legalComments: 'none' })).outputFiles[0].text.trim();
const texts = Object.fromEntries(readdirSync(at('../works/')).map((name) => [name.replace('.txt', ''), read(`../works/${name}`)]));
const parts = { style: read('style.css'), main, texts: JSON.stringify(texts), wasm: readFileSync(at('../_build/kame.wasm'), 'base64') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
