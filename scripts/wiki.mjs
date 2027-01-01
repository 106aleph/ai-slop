#!/usr/bin/env node
// wiki/ の文書に、本館と別館の部屋の一覧を入れて、GitHub の wiki に置く形で書き出す。
// 使い方: node scripts/wiki.mjs 置き場所
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOORS } from '../apps/web/annex/doors.ts';
import { ROOMS } from '../apps/web/shared/rooms.ts';

const SITE = 'https://106aleph.github.io/ai-slop/';
const FROM = fileURLToPath(new URL('../wiki/', import.meta.url));
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
const LISTS = {
  '<!-- 本館 -->': () => table(['階', '部屋', '何があるか'], ROOMS.map(({ floor, name, page, about }) => [`${floor}F`, `[${name}](${SITE}${page})`, about])),
  '<!-- 別館 -->': () => table(['部屋', '何をするものか', '名前', '言語'], DOORS.map(({ name, title, about, lang, live }) => [`[${title}](${SITE}annex.html#${name})${live ? '（ここで動く）' : ''}`, about, `[${name}](https://github.com/106aleph/ai-slop/tree/main/projects/${name})`, lang])),
};

/** ファイルの名前と、できあがりの中身 */
export const pages = () => new Map(readdirSync(FROM).filter((name) => name.endsWith('.md')).sort().map((name) => [name, Object.entries(LISTS).reduce((text, [mark, list]) => text.replace(mark, list), readFileSync(join(FROM, name), 'utf8'))]));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [to] = process.argv.slice(2);
  if (!to) { console.error('使い方: node scripts/wiki.mjs 置き場所'); process.exit(2); }
  mkdirSync(to, { recursive: true });
  for (const [name, text] of pages()) writeFileSync(join(to, name), text);
  console.log(`${pages().size} ページ書きました`);
}
