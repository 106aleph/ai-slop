#!/usr/bin/env node
// CI の図（docs/ci.mmd）を、行数の掟を守れるように詰め込んで README に載せる。`node scripts/ci-figure.mjs`

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

const packed = readFileSync(path('docs/ci.mmd'), 'utf8')
  .replace(/^%%.*\n/gm, '')
  .trim()
  .split(/\n\n+/)
  .map((block) => `${block.split('\n').join('; ')};`)
  .join('\n');

const readme = readFileSync(path('README.md'), 'utf8');
const updated = readme.replace(/```mermaid\n[^]*?```/, () => `\`\`\`mermaid\n${packed}\n\`\`\``);

// --check: 書き換えずに、README が古くないかだけ確認する
if (!process.argv.includes('--check')) writeFileSync(path('README.md'), updated);
else if (updated !== readme) {
  console.error('エラー: README の図が古いままです。node scripts/ci-figure.mjs を実行してください');
  process.exit(1);
}
