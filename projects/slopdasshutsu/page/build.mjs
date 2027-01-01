// 画面を、1 枚の HTML にまとめる。スクリプトは入れない。使い方: node page/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8').trim();
const COLORS = { black: '黒', red: '赤', blue: '青', yellow: '黄', green: '緑' };
// ラベルには、1 つ前の値をかいておく。押すと、自分の値になる
const wheel = (id, values, face) => values.map((value, k) => face(values.at(k - 1), `<input type="radio" name="${id}" id="${id}-${value}" aria-label="${COLORS[value] ?? value}"${k ? '' : ' checked'}>`)).join('');
const digits = (id) => wheel(id, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], (now, input) => `<label>${input}${now}</label>`);
const colors = (id) => wheel(id, Object.keys(COLORS), (now, input) => `<label class="${now}">${input}</label>`);
const parts = { style: read('style.css'), d1: digits('d1'), d2: digits('d2'), d3: digits('d3'), c1: colors('c1'), c2: colors('c2'), c3: colors('c3') };
mkdirSync(at('../dist/'), { recursive: true });
writeFileSync(at('../dist/index.html'), `${read('index.html').replace(/\/\*(\w+)\*\//g, (whole, name) => parts[name] ?? whole)}\n`);
