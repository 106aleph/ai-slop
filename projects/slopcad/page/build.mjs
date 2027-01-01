// 画面を、1 枚の HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
const pack = async (path) => (await build({ entryPoints: [at(path)], bundle: true, minify: true, charset: 'utf8', format: 'esm', target: 'es2022', write: false, legalComments: 'none' })).outputFiles[0].text.trim().replaceAll('</script', '<\\/script');
const texts = Object.fromEntries(readdirSync(at('../models/')).sort().map((name) => [name.replace('.txt', ''), read(`../models/${name}`)]));
const parts = { style: read('style.css'), main: await pack('main.js'), worker: await pack('worker.js'), texts: JSON.stringify(texts) };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
