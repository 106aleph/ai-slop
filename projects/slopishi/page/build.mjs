// 画面を、1 枚の HTML にまとめる。先に Agda で _build/ を作っておく。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
const pack = async (path, format, extra) => (await build({ entryPoints: [at(path)], nodePaths: [at('../_build')], bundle: true, minify: true, charset: 'utf8', format, target: 'es2022', write: false, legalComments: 'none', ...extra })).outputFiles[0].text.trim();
const proof = read('../Ishi.agda').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const parts = { style: read('style.css'), main: await pack('main.js', 'iife'), proof };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
// テストと端末から読む分
writeFileSync(at('../_build/ishi.mjs'), await pack('../ishi.js', 'esm', { platform: 'node' }));
