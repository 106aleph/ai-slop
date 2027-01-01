#!/usr/bin/env node
// コードの依存関係を読み取って、docs/deps.dot にする。
// 使い方: node scripts/deps.mjs           書き出す（続けて `node scripts/ci-figure.mjs deps` で docs/deps.svg になる）
//         node scripts/deps.mjs --check   今のコードと合っているか確かめる
//
// 線は 2 種類。実線は「読み込んでいる」（import、#include、同じパッケージの名前を使う）、
// 破線は「動かしている」「作っている」（シェルやワークフローに、その場所が書いてある）。

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CODE = /\.(ts|tsx|jsx|svelte|vue|mjs|js|peggy|wgsl|py|rs|go|c|h|cpp|hpp|hs|ml|ex|exs|pl|pm|php|rb|java|kt|sh|tf|sql|html|zig|frag|vert|v|dsp|fs|dart|nim|d|res|hx|wat|coffee|f|agda|lua|cljs|purs)$/;
const TEST = /(^|\/)(tests?|t|e2e)\/|[._](test|spec)\.|(^|\/)test\.\w+$|Test\.java$|\/tests\.py$|(^|\/)(build|check)\.(mjs|sh)$/;

/** 読む場所と、枠の名前と、色。上から順に、最初に合ったところに入る */
const AREAS = [
  [/^apps\/web\/shared\//, '共用', '#d6186f'],
  [/^apps\/web\/offline\//, 'つながらないとき', '#1268d6'],
  [/^apps\/web\/([^/]+)\//, (name) => `${name}.html`, '#1268d6'],
  [/^apps\/web\//, 'ページを作る', '#1268d6'],
  [/^apps\/(library|language)/, '道具の中身', '#d6186f'],
  [/^apps\/[^/]+$/, 'apps', '#00869b'],
  [/^apps\/([^/]+)/, (name) => `apps/${name}`, '#00869b'],
  [/^projects\/([^/]+)\//, (name) => `別館 ${name}`, '#d95f00'],
  [/^scripts\//, 'scripts', '#1a8a3a'],
  [/^auth\//, 'auth', '#85512f'],
  [/^admin\//, 'admin', '#85512f'],
  [/^ledger\//, 'ledger', '#8b2fc9'],
  [/^junk\//, 'junk', '#a67c00'],
  [/^(infra|k8s|microvm|relay)\//, '建てるもの', '#4a4fd0'],
  [/^\.github\/workflows\//, 'ワークフロー', '#5b6675'],
];

const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const all = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1024 ** 3 }).split('\n').filter((file) => file && existsSync(join(ROOT, file)));
const known = new Set(all);
const files = all.filter((file) => AREAS.some(([where]) => where.test(file)) && !/^relay\/(zero|answers)/.test(file)
  && (CODE.test(file) || /^\.github\/workflows\//.test(file)) && !TEST.test(file) && !/\/migrations\/|__init__|postcss|\.d\.ts$/.test(file)
  && !/^(projects\/.*\/(example|examples|scenes|games)\/|apps\/web\/banner)/.test(file));
const nodes = new Set(files);
const areaOf = (file) => { const [where, name, color] = AREAS.find(([one]) => one.test(file)); return { name: typeof name === 'string' ? name : name(where.exec(file)[1]), color }; };

const links = new Map(); // 「元 先」 → 種類
const outside = new Map(); // 外から来たもの → 使っているファイル
const link = (from, to, kind = '読む') => { if (from !== to && nodes.has(from) && nodes.has(to) && links.get(`${from} ${to}`) !== '読む') links.set(`${from} ${to}`, kind); };
const use = (from, name) => { if (!outside.has(name)) outside.set(name, new Set()); outside.get(name).add(from); };

/** 注釈を消す。注釈に書いてあるだけの名前を、数えないため */
const bare = (text, file) => /\.(py|rb|ex|exs|pl|pm|sh|tf)$/.test(file) ? text.replace(/^\s*#.*$/gm, '') : /\.(ml)$/.test(file) ? text.replace(/\(\*[^]*?\*\)/g, '') : /\.hs$/.test(file) ? text.replace(/--.*$/gm, '') : text.replace(/\/\*[^]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
const find = (base, name) => ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts'].map((end) => normalize(join(dirname(base), name)) + end).find((file) => nodes.has(file));
const same = (file, end) => files.filter((other) => other !== file && extname(other) === end && areaOf(other).name === areaOf(file).name);

/** 同じ部屋の中のファイルを、どう書いて呼ぶか。名前を渡すと、さがす形になる */
const NEAR = {
  '.v': (name) => `\\b${name}\\b`,
  '.fs': (name) => `\\b${name}\\.|^open ${name}\\b`,
  '.dart': (name) => `import '[^']*\\b${name}\\.dart'`,
  '.nim': (name) => `^\\s*(import|include|from) .*\\b${name}\\b`,
  '.d': (name) => `^\\s*import .*\\b${name}\\b`,
  '.res': (name) => `\\b${name}\\.`,
  '.hx': (name) => `\\b${name}\\b`,
  '.coffee': (name) => `from ['"][^'"]*${name}`,
  '.purs': (name) => `^import ${name}\\b`,
};

for (const file of files) {
  const text = bare(read(file), file);
  const end = extname(file);
  if (['.ts', '.tsx', '.jsx', '.svelte', '.vue', '.mjs', '.js', '.html'].includes(end)) {
    for (const [, name] of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|<script[^>]*\ssrc=|new URL\(\s*)['"]([^'"\n]+)['"]/g)) {
      const clean = name.replace(/\?.*$/, '');
      const local = clean.startsWith('.') ? find(file, clean) : undefined;
      if (local) link(file, local);
      else if (!/^(\.|https?:|node:|virtual:|data:|#|\$)/.test(clean) && /^(@[\w.-]+\/)?[\w.-]+/.test(clean)) use(file, clean.match(/^(@[\w.-]+\/)?[\w.-]+/)[0]);
    }
  } else if (NEAR[end]) {
    for (const other of same(file, end)) if (new RegExp(NEAR[end](basename(other, end)), 'm').test(text)) link(file, other);
  } else if (end === '.py') {
    for (const [, dots, from, names] of text.matchAll(/^\s*from\s+(\.*)([\w.]*)\s+import\s+([^\n#]+)/gm)) {
      const near = dots ? dirname(file) : undefined;
      const spots = [from, ...names.replace(/[()]/g, '').split(',').map((one) => [from, one.trim().split(' ')[0]].filter(Boolean).join('.'))].filter(Boolean).map((one) => `${one.replaceAll('.', '/')}.py`);
      const local = spots.flatMap((spot) => [near && normalize(join(near, spot)), ...files.filter((other) => other.endsWith(`/${spot}`) && areaOf(other).name === areaOf(file).name)]).filter((one) => one && nodes.has(one));
      for (const one of local) link(file, one);
      if (!local.length && !dots && /^(django|numpy)/.test(from)) use(file, from.split('.')[0]);
    }
    for (const [, name] of text.matchAll(/^\s*import\s+(numpy|django)/gm)) use(file, name);
  } else if (['.c', '.h', '.cpp', '.hpp'].includes(end)) {
    for (const [, name] of text.matchAll(/^#include\s+"([^"]+)"/gm)) link(file, normalize(join(dirname(file), name)));
    // 見出しのファイルに書いた関数は、同じ名前の .c か .cpp にある
  } else if (end === '.zig') {
    for (const [, name] of text.matchAll(/@import\("([^"]+\.zig)"\)/g)) link(file, normalize(join(dirname(file), name)));
  } else if (end === '.rs') {
    for (const other of same(file, '.rs')) {
      const name = basename(other, '.rs');
      if (name === 'lib' ? basename(file) === 'main.rs' && /\bslop\w+::/.test(text) : new RegExp(`\\bmod ${name};|\\b(crate|super|slop\\w+)::(\\{[^}]*\\b)?${name}\\b`).test(text)) link(file, other);
    }
  } else if (['.go', '.kt', '.java', '.php', '.rb', '.ex', '.exs'].includes(end)) {
    // 同じパッケージの中は import を書かないので、ほかのファイルが決めた名前を使っているかで見る
    for (const other of same(file, end)) {
      const made = [...bare(read(other), other).matchAll({
        '.go': /^(?:func(?: \([^)]*\))?|type|var|const) (\w+)/gm, '.kt': /^(?:\w+ )*(?:class|object|interface|fun) (\w+)/gm, '.java': /^(?:\w+ )*(?:class|interface|record|enum) (\w+)/gm,
        '.php': /^(?:final |abstract )?class (\w+)/gm, '.rb': /^\s*(?:class|module) (\w+)/gm, '.ex': /^defmodule ([\w.]+)/gm, '.exs': /^defmodule ([\w.]+)/gm,
      }[end])].map(([, name]) => name.split('.').at(-1)).filter((name) => name.length > (end === '.go' ? 3 : 2) && !/^(main|init|String|Slop\w+)$/.test(name));
      if (made.some((name) => new RegExp(`\\b${name}\\b`).test(text))) link(file, other);
    }
  } else if (end === '.hs') for (const [, name] of text.matchAll(/^import\s+(?:qualified\s+)?(\w+)/gm)) link(file, join(dirname(file), `${name}.hs`));
  else if (end === '.ml') for (const other of same(file, '.ml')) { const name = basename(other, '.ml'); if (new RegExp(`\\b${name[0].toUpperCase()}${name.slice(1)}\\b`).test(text)) link(file, other); }
  else if (['.pl', '.pm'].includes(end)) for (const other of same(file, '.pm')) if (new RegExp(`\\b(use|require) [\\w:]*${basename(other, '.pm')}\\b`).test(text)) link(file, other);

  // 動かしている、読み書きしている: 本文に、そのファイルの場所が書いてある
  if (/\.(sh|mjs|yml|tf|ts)$/.test(file)) for (const [spot] of text.matchAll(/[\w./-]+\.(mjs|sh|py|rs|go|ts|sql|tf|html)\b/g)) {
    for (const one of [spot.replace(/^(\.\/|.*?workspace\/)/, ''), normalize(join(dirname(file), spot))]) if (known.has(one)) link(file, one, '動かす');
  }
}
// npm の命令と、フォルダーごと動かすもの
const workflow = (name) => `.github/workflows/${name}.yml`;
for (const [from, to] of [['apps/web/build.ts', 'apps/web/offline/sw.ts'], [workflow('web'), 'apps/web/build.ts'], [workflow('infra'), 'infra/main.tf'], [workflow('ci'), 'k8s/run.sh'], ['infra/main.tf', 'k8s/run.sh'], ['infra/main.tf', 'microvm/run.sh']]) link(from, to, '動かす');
// ページは、中の main から始まる。build.ts が全部をまとめる
for (const file of files) if (/^apps\/web\/[^/]+\/index\.html$/.test(file)) link('apps/web/build.ts', file, '動かす');

/** ファイルの初めの注釈から、何をしているかを 1 文だけ取り出す */
function about(file) {
  const lines = read(file).split('\n').slice(0, 5);
  const line = lines.map((one) => one.match(/^\s*(?:\/\/[/!]?|#|--|\(\*+|\/?\*+|"""|;)\s*([^!].*)/)?.[1]?.replace(/\s*(\*\)|\*\/|""")\s*$/, '').trim())
    .find((one) => one && /[ぁ-んァ-ヶ一-龠]/.test(one) && !/^使い方/.test(one));
  const title = /\.html$/.test(file) ? read(file).match(/<title>([^<]+)/)?.[1] : /^\.github/.test(file) ? undefined : undefined;
  const text = (line ?? title ?? '').split('。')[0].replace(/["\\]/g, '').replace(/`/g, '');
  const letters = [...text];
  if (letters.length <= 22) return text;
  const second = letters.slice(22, 44).join('');
  return `${letters.slice(0, 22).join('')}\\n${second}${letters.length > 44 ? '…' : ''}`;
}

/** 輪になっているところ（互いに読み込んでいるファイルの組） */
function loops() {
  const next = new Map(files.map((file) => [file, []]));
  for (const [pair, kind] of links) if (kind === '読む') { const [a, b] = pair.split(' '); next.get(a).push(b); }
  const found = [];
  const order = new Map();
  const low = new Map();
  const stack = [];
  const visit = (file) => {
    order.set(file, order.size);
    low.set(file, order.get(file));
    stack.push(file);
    for (const other of next.get(file)) {
      if (!order.has(other)) { visit(other); low.set(file, Math.min(low.get(file), low.get(other))); } else if (stack.includes(other)) low.set(file, Math.min(low.get(file), order.get(other)));
    }
    if (low.get(file) !== order.get(file)) return;
    const group = stack.splice(stack.indexOf(file));
    if (group.length > 1) found.push(group);
  };
  for (const file of files) if (!order.has(file)) visit(file);
  return found;
}

const id = (file) => `"${file}"`;
const touched = new Set([...links.keys()].flatMap((pair) => pair.split(' ')).concat([...outside.values()].flatMap((set) => [...set])));
const shownFiles = files.filter((file) => touched.has(file));
const groups = Map.groupBy(shownFiles, (file) => areaOf(file).name);
const rings = loops();
const ringed = new Set(rings.flat());
const reads = [...links.values()].filter((kind) => kind === '読む').length;
// 1 つの枠からしか使われていない外のものは、使っている側の箱に書く。線を減らすため
const wide = (users) => new Set([...users].map((user) => areaOf(user).name)).size > 1;
const shared = [...outside].filter(([, users]) => wide(users)).sort(([a], [b]) => a < b ? -1 : 1);
const own = new Map();
for (const [name, users] of outside) if (!wide(users)) for (const user of users) { own.set(user, [...(own.get(user) ?? []), name].sort()); }

const out = [
  '// コードの依存関係。scripts/deps.mjs が、ソースを読んで作る。手で直さない',
  'digraph deps {',
  '  graph [rankdir=TB, bgcolor="#fffdf6"]',
  '  node [shape=box, style="rounded,filled", color="#5b6675", fontsize=13]',
  '  edge [color="#5b6675"]',
  `  total [label="ファイル ${shownFiles.length} 個、読み込み ${reads} 本", desc="動かす、作るは ${links.size - reads} 本。\\n輪になっているのは ${rings.length} 組", fontsize=34, color="#1b2230", solid=true]`,
];
let n = 0;
for (const [name, members] of [...groups].sort(([a], [b]) => a < b ? -1 : 1)) {
  const { color } = areaOf(members[0]);
  out.push(`  subgraph cluster_a${n++} { label="${name}"; style="rounded,filled"; color="${color}"; node [color="${color}"]`);
  const short = (file) => name === 'ワークフロー' || name === '建てるもの' ? file.replace('.github/workflows/', '') : file.replace(/^(apps\/web\/[^/]+|projects\/[^/]+|[^/]+\/(?!web)[^/]+|[^/]+)\//, '');
  for (const file of members) {
    const desc = [about(file), ...(own.get(file) ? [`外: ${own.get(file).slice(0, 3).join('、')}${own.get(file).length > 3 ? ` ほか ${own.get(file).length - 3}` : ''}`] : [])].filter(Boolean).join('\\n');
    out.push(`    ${id(file)} [label="${short(file)}"${desc ? `, desc="${desc}"` : ''}${ringed.has(file) ? ', color="#d92b1c", penwidth=2' : ''}]`);
  }
  out.push('  }');
}
if (shared.length) {
  out.push('  subgraph cluster_outside { label="外から来たもの（2 つ以上の枠が使っている）"; style="rounded,filled"; color="#5b6675";');
  for (const [name, users] of shared) out.push(`    ${id(`外 ${name}`)} [label="${name}", desc="${users.size} か所が使う"]`);
  out.push('  }');
}
for (const [pair, kind] of [...links].sort(([a], [b]) => a < b ? -1 : 1)) {
  const [from, to] = pair.split(' ');
  const loop = kind === '読む' && rings.some((ring) => ring.includes(from) && ring.includes(to));
  out.push(`  ${id(from)} -> ${id(to)} [color="${loop ? '#d92b1c' : areaOf(from).color}"${kind === '読む' ? '' : ', style=dashed'}]`);
}
for (const [name, users] of shared) for (const user of [...users].sort()) out.push(`  ${id(user)} -> ${id(`外 ${name}`)} [color="#5b6675"]`);
out.push(
  '  subgraph cluster_legend { label="凡例"',
  '    g1 [row="線の種類", sample="thin", label="読み込んでいる"]; g2 [row="線の種類", sample="dashed", label="動かしている、作っている"]',
  '    f0 [row="枠と線の色", sample="frame", label="ページ", color="#1268d6"]; f1 [row="枠と線の色", sample="frame", label="みんなで使うもの", color="#d6186f"]; f2 [row="枠と線の色", sample="frame", label="別館", color="#d95f00"]; f3 [row="枠と線の色", sample="frame", label="ほかの道具", color="#00869b"]; f4 [row="枠と線の色", sample="frame", label="集計と図", color="#1a8a3a"]; f5 [row="枠と線の色", sample="frame", label="建てるもの", color="#4a4fd0"]; f6 [row="枠と線の色", sample="frame", label="監視盤と認証", color="#85512f"]; f7 [row="枠と線の色", sample="frame", label="台帳", color="#8b2fc9"]; f8 [row="枠と線の色", sample="frame", label="不要なスクリプト", color="#a67c00"]; f9 [row="枠と線の色", sample="frame", label="ワークフロー、外のもの", color="#5b6675"]',
  '    g6 [row="線の色", sample="color", label="互いに読み込んで、輪になっている", color="#d92b1c"]',
  '  }',
  '}',
);
const dot = `${out.join('\n')}\n`;

if (process.argv.includes('--check')) {
  if (read('docs/deps.dot') !== dot) { console.error('docs/deps.dot が古いです。`node scripts/deps.mjs` と `node scripts/ci-figure.mjs deps` を動かしてください'); process.exit(1); }
  // 図は、どの元から作ったかを覚えている
  for (const name of ['ci', 'deps']) {
    const hash = createHash('sha256').update(read(`docs/${name}.dot`)).digest('hex');
    if (!read(`docs/${name}.svg`).includes(`data-source="${hash}"`)) { console.error(`docs/${name}.svg が古いです。\`node scripts/ci-figure.mjs ${name}\` を動かしてください`); process.exit(1); }
  }
  console.log('docs/deps.dot は、今のコードと合っています');
} else {
  writeFileSync(join(ROOT, 'docs', 'deps.dot'), dot);
  console.log(`ファイル ${shownFiles.length} 個、読み込み ${reads} 本、動かす ${links.size - reads} 本、輪 ${rings.length} 組`);
  for (const ring of rings) console.log(`輪: ${ring.join(' ')}`);
}
