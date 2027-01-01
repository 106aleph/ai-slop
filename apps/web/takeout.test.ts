import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOMS } from './shared/rooms.ts';
import { carry } from './shared/sill.ts';
import { gather, takeout } from './takeout.ts';

const bag = mkdtempSync(join(tmpdir(), 'takeout-'));
const names = ROOMS.map(({ page }) => page.replace('.html', ''));

test('どの部屋も持って帰れて、許諾文が付き、ほかの部屋は混ざらない', () => {
  for (const name of names) {
    const to = join(bag, name);
    takeout(name, to);
    assert.match(readFileSync(join(to, 'LICENSE'), 'utf8'), /MIT License/, name);
    assert.ok(readFileSync(join(to, 'README.md'), 'utf8').startsWith(`# ${ROOMS.find(({ page }) => page === `${name}.html`)!.name}\n`), name);
    if (!existsSync(join(to, 'package.json'))) { assert.ok(existsSync(join(to, 'index.html')), name); continue; }
    // 蛍光ペンだけは、線の引き方を診断に頼っている
    const friends = ['licenses', 'shared', name, ...name === 'marker' ? ['check'] : []].sort();
    assert.deepEqual(readdirSync(join(to, 'apps/web')).sort(), friends, name);
  }
});

test('部品は、その部屋で使うものだけを入れる', () => {
  const { parts, kits } = gather('game');
  assert.deepEqual(parts, ['matter-js', 'vite', 'vite-plugin-singlefile']);
  assert.deepEqual(kits, []);
  assert.deepEqual(gather('check').kits, ['engine', 'svelte']);
  assert.ok(gather('failures').parts.includes('@sqlite.org/sqlite-wasm'));
  for (const file of ['docs/miai/LICENSE-mikiri.txt', 'docs/band/LICENSE-FluidR3.txt']) assert.ok(gather('mahjong').files.includes(file), file);
});

test('ほかの階への道は、公開している館へつなぐ', () => {
  for (const name of ['ci', 'admin', 'reserve']) {
    const html = readFileSync(join(bag, name, 'index.html'), 'utf8');
    assert.ok(!/serviceWorker|app\.webmanifest|id="take"/.test(html), name);
    for (const page of names.filter((other) => other !== name)) assert.ok(!new RegExp(`['"]${page}\\.html['"]`).test(html), `${name} から ${page}`);
  }
});

test('もうある場所には置かない。ない部屋は、ないと言う', () => {
  assert.throws(() => takeout('game', join(bag, 'game')), /もうあります/);
  assert.throws(() => takeout('rooftop', join(bag, 'rooftop')), /という部屋はありません/);
});

test('部屋に書いてある 1 行で、その部屋が持って帰れる', () => {
  for (const name of names) assert.ok(readFileSync(new URL(`../../docs/${name}.html`, import.meta.url), 'utf8').includes(carry(name).replaceAll('&', '&amp;')), name);
});
