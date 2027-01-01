// 画面を、1 枚の HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
// fengari は、ブラウザーだとわかると、ファイルを読む部品を使わない
const main = (await build({ entryPoints: [at('main.js')], bundle: true, minify: true, charset: 'utf8', format: 'iife', target: 'es2022', write: false, legalComments: 'none', define: { 'process.env.FENGARICONF': 'undefined', process: 'undefined' }, external: ['fs', 'os', 'child_process', 'tmp', 'readline-sync'] })).outputFiles[0].text.trim();
// 題は、模様の 1 行めにある
const files = Object.fromEntries(['yuki', 'inu', 'yabane', 'nami', 'kouki'].map((name) => { const text = `${read(`../moyo/${name}.lua`)}\n`; return [text.match(/^-- (.+?)。/)[1], text]; }));
const parts = { style: read('style.css'), main: main.replaceAll('</script', '<\\/script'), files: JSON.stringify(files).replaceAll('<', '\\u003c') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
