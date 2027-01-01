import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('dist/index.html', import.meta.url), 'utf8');
const [style] = page.match(/(?<=<style>)[\s\S]*(?=<\/style>)/); const css = style.replace(/\/\*[\s\S]*?\*\//g, '');
const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

test('スクリプトが、1 行も入っていない', () => {
  assert.doesNotMatch(page, /<script|\son\w+=|javascript:/i);
  assert.match(page, /default-src 'none'; style-src 'unsafe-inline'; img-src data:;/);
  assert.doesNotMatch(page, /\/\*(d|c)\d\*\//);
});

test('CSS が見ているしかけは、全部ページにある。同じ名前は 2 つない', () => {
  assert.equal(new Set(ids).size, ids.length);
  // 色の番号（#1b2230 など）は、かっこの外の値にしか出てこない
  for (const [, id] of css.matchAll(/#([a-z][\w-]*)(?::checked|(?=[\s,{)]))/g)) if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/.test(id)) assert.ok(ids.includes(id), id);
  for (const [, id] of page.matchAll(/<input type="checkbox" id="([^"]+)"/g)) assert.ok(css.includes(`#${id}:checked`), id);
});

test('まわす番号は、0 から 9 まで。今の値の次が、押せる', () => {
  for (const name of ['d1', 'd2', 'd3']) {
    const labels = [...page.matchAll(new RegExp(`name="${name}" id="${name}-(\\d)"[^>]*>(\\d)</label>`, 'g'))].map((m) => [Number(m[2]), Number(m[1])]);
    assert.equal(labels.length, 10); for (const [now, next] of labels) assert.equal(next, (now + 1) % 10);
  }
});

test('ドアの番号は議事録と、引き出しの色はボードと合う', () => {
  const door = [...css.match(/form:has\(#d1-[^{]*/)[0].matchAll(/#d\d-(\d)/g)].map((m) => m[1]);
  assert.deepEqual([...page.match(/<g class="minutes">[\s\S]*?<\/g>/)[0].matchAll(/(\d) [人件回]/g)].map((m) => m[1]), door);
  const drawer = [...css.match(/form:has\(#c1-[^{]*/)[0].matchAll(/#c\d-(\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...page.match(/<g class="dots">[\s\S]*?<\/g>/)[0].matchAll(/class="(red|blue|yellow|green)"/g)].map((m) => m[1]), drawer);
});
