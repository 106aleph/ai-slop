// 画面を、1 枚の HTML にまとめる。先に CoffeeScript を _build/ に直しておく。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Case } from '../_build/case.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
const rules = read('../src/suiri.pl');
const worker = (await build({ entryPoints: [at('worker.js')], bundle: true, minify: true, charset: 'utf8', format: 'iife', target: 'es2022', write: false, legalComments: 'none' })).outputFiles[0].text.trim();
// 1 つめの事件だけは、先に作っておく。開いてすぐ遊べるように
const { clues, steps, culprit, rows } = new Case(rules, 2687);
const first = JSON.stringify({ seed: 2687, clues, steps, culprit, rows });
const parts = { style: read('style.css'), main: read('main.js'), worker, rules, first, shown: rules.replaceAll('&', '&amp;').replaceAll('<', '&lt;') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (_, name) => parts[name])}\n`);
