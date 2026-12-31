#!/usr/bin/env node
// OpenTofu には画面がないので、状態を 1 枚の HTML にする。
// 使い方: tofu -chdir=infra show -json | node infra/screen.mjs > admin/infra.html

import { readFileSync } from 'node:fs';

const NAMES = { db: 'PostgreSQL', cluster: 'Kubernetes', microvm: 'MicroVM' };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const show = (value) => escape(typeof value === 'string' ? value : JSON.stringify(value));

const { values } = JSON.parse(readFileSync(0, 'utf8'));
const resources = values?.root_module?.resources ?? [];
const outputs = Object.entries(values?.outputs ?? {});

const state = (resource) => {
  if (resource.tainted) return '建て損ねました。もう一度 apply してください';
  return resource.name === 'microvm' ? '建てましたが、もうありません' : '建っています';
};
const row = (name, value) => `<tr><th scope="row">${escape(name)}</th><td>${show(value)}</td></tr>`;

const cards = resources
  .map(
    (resource) => `<section>
  <h2 class="plate">${escape(NAMES[resource.name] ?? resource.name)}</h2>
  <table>
    ${row('状態', state(resource))}
    ${row('住所', resource.address)}
    ${row('識別番号', resource.values.id ?? '不明')}
    ${row('指紋', resource.values.triggers_replace?.[0] ?? 'なし')}
    ${resource.values.input?.slops === undefined ? '' : row('スロップの回数', resource.values.input.slops)}
  </table>
</section>`,
  )
  .join('\n');

process.stdout.write(`<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenTofu の状態</title>
<style>
body { margin: 0; padding: clamp(8px, 2vw, 28px); background: #565b58; color: #1c1f1d; font: 16px/1.6 "BIZ UDPGothic", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", sans-serif; }
main { max-width: 900px; margin: 0 auto; padding: clamp(16px, 3vw, 32px); background: #b6b4a8; border: 1px solid #3d413f; }
.plate { display: inline-block; margin: 0; padding: 2px 14px; background: #f8f8f3; border: 1px solid #1c1f1d; font-size: 1rem; }
h1.plate { font-size: 1.6rem; padding: 6px 22px; }
section { margin-top: 32px; }
table { width: 100%; margin-top: 14px; border-collapse: collapse; background: #f8f8f3; border: 1px solid #1c1f1d; }
th, td { padding: 7px 14px; text-align: left; vertical-align: top; border-bottom: 1px solid #b9d5c5; overflow-wrap: anywhere; }
th { width: 9em; font-weight: 400; }
</style>
</head>
<body>
<main>
<h1 class="plate">OpenTofu の状態</h1>
<p>${escape(new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }).replace(/^\d+/, (year) => `皇紀 ${Number(year) + 660}`))} 時点。この画面からは何も操作できません。</p>
${cards || '<p>何も建っていません。リポジトリとしては健全な状態です。</p>'}
${outputs.length ? `<section><h2 class="plate">出力</h2><table>${outputs.map(([name, { value }]) => row(name, value)).join('')}</table></section>` : ''}
</main>
</body>
</html>
`);
