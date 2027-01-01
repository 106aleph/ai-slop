#!/usr/bin/env node
// 公開用の監視盤（docs/admin.html）を作る。GitHub Pages に置かれる。
// 使い方: node scripts/public-panel.mjs
//
// admin/index.html に、「ほかの画面」の再現（admin/replica.html）と、リポジトリから拾ったデータをつなぐ。
// 本物の画面は localhost にあり、公開したページからは開けないため。くわしくは docs/ADMIN_PANEL_DEPLOY.md。

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { furnish } = await import('../apps/web/shared/sill.ts');

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const read = (name) => readFileSync(path(name), 'utf8');
const all = (text, pattern) => [...text.matchAll(pattern)].map(([, found]) => found);

function replace(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`1 か所だけあるはずのものが、違う数ある: ${from}`);
  return text.replace(from, () => to);
}

export function build() {
  const sources = [...readdirSync(path('bulk')).sort().map((name) => `bulk/${name}`), 'api/v1/numbers'];
  const data = {
    jobs: read('k8s/slop.yaml').split(/^---$/m).filter((part) => part.includes('kind: Job')).map((part) => ({
      name: part.match(/^  name: (.+)$/m)[1],
      command: JSON.parse(all(part, /^          command: (\[.+\])$/gm).at(-1)).join(' ').split('\n')[0],
    })),
    resources: all(read('infra/main.tf'), /^resource "terraform_data" "(\w+)"/gm),
    panels: JSON.parse(read('grafana/dashboards/iikanji.json')).panels.filter(({ type }) => type === 'stat').map(({ title }) => title),
    interpretations: all(read('junk/iikanji/schema.sql').match(/INSERT INTO 解釈[^;]+/)[0], /^  \('(.+)'\)/gm),
    sources: sources.map((name) => ({ path: name, lines: read(name).replace(/\n$/, '').split('\n').length })),
  };
  const replica = replace(read('admin/replica.html'), '/*DATA*/null', JSON.stringify(data).replace(/</g, '\\u003c'));

  let page = read('admin/index.html');
  // 行き先が見ている人の PC になってしまうので、localhost へのリンクは外す
  page = page.replace(/'http:\/\/localhost:\d+\/[^']*'/g, "'#screens'");
  page = replace(page, "'infra.html'", "'#screens'");
  page = replace(page, 'スイッチは偽物です。<code>node admin/server.mjs</code> を動かして、表示された URL を開くと本物になります。',
    '公開版です。スイッチは偽物です。本物は、リポジトリを手元に持ってきて <code>node admin/server.mjs</code> を動かすと使えます。');
  page = replace(page, '<code>bash admin/open.sh</code> で全部開けるようになります。', '全部開けます。ただし、中身は再現です。');
  page = replace(page, '制御サーバーにつながっていないとき、この盤のスイッチはどこにもつながっていません。そのとき本物なのは「API」のランプと、「ほかの画面」と、計器の上の 2 つだけです。',
    'この盤のスイッチはどこにもつながっていません。本物なのは「API」のランプと、計器の上の 2 つと、台帳の中身だけです。');
  page = replace(page, '<!DOCTYPE html>\n', '<!DOCTYPE html>\n<!-- scripts/public-panel.mjs が作ったもの。直すなら admin/index.html か admin/replica.html を直して、作り直す -->\n');
  // 公開版にだけ、ほかの部屋と同じ帯を付ける
  page = replace(furnish(page, 'admin.html'), '</head>', '<style>.sill { --pad: clamp(8px, 2vw, 28px); margin: calc(var(--pad) * -1) calc(var(--pad) * -1) var(--pad); }</style>\n</head>');
  // 一度開いたら、つながらないときも開けるようにする（apps/web/offline/sw.ts）
  page = replace(page, '<title>', '<link rel="manifest" href="app.webmanifest">\n<link rel="apple-touch-icon" href="icon-180.png">\n<title>');
  return replace(page, '</body>', `${replica}<script>${read('apps/web/shared/stamp.js').trim()}</script>\n<script>navigator.serviceWorker?.register('sw.js').catch(() => {});</script>\n</body>`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(path('docs/admin.html'), build());
  console.log('docs/admin.html を作りました');
}
