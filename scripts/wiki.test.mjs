import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { pages } from './wiki.mjs';

const root = new URL('../', import.meta.url);
const all = pages();

test('wiki: 部屋の一覧が入っていて、目印が残っていない', () => {
  for (const [name, text] of all) assert.doesNotMatch(text, /<!--/, name);
  const rows = (name) => all.get(name).split('\n').filter((line) => /^\| (?:\d+F|\[)/.test(line)).length;
  assert.equal(rows('館内案内.md'), readdirSync(new URL('docs/', root)).filter((name) => name.endsWith('.html') && !['index.html', 'annex.html'].includes(name)).length);
  assert.equal(rows('別館.md'), readdirSync(new URL('projects/', root), { withFileTypes: true }).filter((one) => one.isDirectory()).length);
});

test('wiki: リンクの先が、全部ある', () => {
  for (const [name, text] of all) {
    for (const [, page] of text.matchAll(/\[\[([^\]]+)\]\]/g)) assert.ok(all.has(`${page}.md`), `${name} の [[${page}]]`);
    for (const [, page] of text.matchAll(/106aleph\.github\.io\/ai-slop\/([\w.-]*)/g)) assert.ok(existsSync(new URL(`docs/${page || 'index.html'}`, root)), `${name} の ${page}`);
    for (const [, path] of text.matchAll(/ai-slop\/(?:blob|tree)\/main\/([^)\s#]+)/g)) assert.ok(existsSync(new URL(path, root)), `${name} の ${path}`);
  }
  for (const name of all.keys()) if (!/^_/.test(name)) assert.ok(all.get('_Sidebar.md').includes(`[[${name.slice(0, -3)}]]`), `横の一覧に ${name} がない`);
});
