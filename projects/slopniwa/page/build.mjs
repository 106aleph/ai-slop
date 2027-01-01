// 画面を、1 枚の HTML にまとめる。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
const main = (await build({ entryPoints: [at('main.js')], bundle: true, minify: true, charset: 'utf8', format: 'iife', target: 'es2022', write: false, legalComments: 'none', alias: { 'sql.js': at('../node_modules/sql.js/dist/sql-wasm-browser.js') } })).outputFiles[0].text.trim();
// SQLite は 690 KB あるので、縮めて入れる
const wasm = gzipSync(readFileSync(at('../node_modules/sql.js/dist/sql-wasm-browser.wasm')), { level: 9 }); wasm[9] = 255;
const parts = { style: read('style.css'), main: main.replaceAll('</script', '<\\/script'), wasm: wasm.toString('base64'), garden: read('../garden.sql').replaceAll(/^--.*\n/gm, '') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
