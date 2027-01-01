#!/usr/bin/env node
// リポジトリ全体の行数の推移を SVG にする。`node scripts/lines.mjs > lines.svg`
// 行数は git の記録から計算します。価値のほうは計算できませんでした。

import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 ** 3 });

if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
  console.error('エラー: shallow clone では推移を計算できません。git fetch --unshallow してください');
  process.exit(1);
}

const parents = new Map(
  git('rev-list', '--parents', 'HEAD').trim().split('\n').map((row) => [row.slice(0, 40), row.split(' ').slice(1)]),
);
const seen = new Set();
// そのコミットまでの総数。GitHub に出る数と合うよう、マージで入った分も数える
const countCommits = (hash) => {
  if (seen.has(hash)) return seen.size;
  seen.add(hash);
  parents.get(hash).forEach(countCommits); // 古い順に呼ぶので、深くはならない
  return seen.size;
};

// main に入った順に、増減を足し上げる（バイナリは「-」なので数えない）
const points = [];
let lines = 0;
let plus = 0;
let minus = 0;
const folders = new Map();
for (const row of git('log', '--first-parent', '-m', '--no-renames', '--reverse', '--numstat', '--format=@%H %ct').split('\n')) {
  if (row.startsWith('@')) {
    const [hash, time] = row.slice(1).split(' ');
    points.push({ commits: countCommits(hash), lines, time: Number(time) * 1000 });
  } else if (/^\d/.test(row)) {
    const [added, deleted, path] = row.split('\t');
    plus += Number(added);
    minus += Number(deleted);
    lines = plus - minus;
    points.at(-1).lines = lines;
    // 日本語のファイル名は、git が "" で囲んで出す
    const folder = path.replace(/^"/, '').split('/')[0];
    folders.set(folder, (folders.get(folder) ?? 0) + Number(added) - Number(deleted));
  }
}

// グラフの枠は正方形。右の余白は、右端の星がはみ出さない幅
const SIDE = 226;
const plot = { left: 448, right: 448 + SIDE, top: 28, bottom: 28 + SIDE };
const WIDTH = plot.right + 34;
const HEIGHT = plot.bottom + 48;
const number = (value) => value.toLocaleString('ja-JP');

// 縦軸は対数。0 行は対数では描けないので、1 行として扱う
const decades = Math.max(1, Math.ceil(Math.log10(Math.max(...points.map((point) => point.lines), 1))));
const start = points[0].commits;
const total = points.at(-1).commits;
// 横軸も対数。最初のコミットは 1 番目なので、縦軸と違って 0 の心配はない
const span = Math.log10(Math.max(total / start, 1.01));
const x = (at) => +(plot.left + (Math.log10(at / start) / span) * (plot.right - plot.left)).toFixed(1);
const y = (value) => +(plot.bottom - (Math.log10(Math.max(value, 1)) / decades) * (plot.bottom - plot.top)).toFixed(1);

// 次のコミットまで行数は変わらないので、階段状に描く
let line = `M${x(start)} ${y(points[0].lines)}`;
for (const point of points.slice(1)) line += `H${x(point.commits)}V${y(point.lines)}`;
const area = `${line}V${plot.bottom}H${plot.left}Z`;

const grid = [];
const rule = (value, name) =>
  `<line class="${name}" x1="${plot.left}" x2="${plot.right}" y1="${y(value)}" y2="${y(value)}"/>`;
for (let power = 0; power <= decades; power++) {
  const value = 10 ** power;
  grid.push(rule(value, power === 0 ? 'axis' : 'grid'));
  grid.push(`<text class="tick" x="${plot.left - 10}" y="${y(value) + 4}" text-anchor="end">${number(value)}${power === 0 ? ' 行' : ''}</text>`);
  // 片対数グラフ用紙の、だんだん詰まっていく細い線
  if (power < decades) for (let n = 2; n <= 9; n++) grid.push(rule(n * value, 'minor'));
}
// 横軸の線は 1〜9 の倍数すべてに引き、数字は 10 の累乗だけに付ける
for (let unit = 1; unit <= total; unit *= 10) {
  for (let n = 1; n <= 9; n++) {
    const at = n * unit;
    if (at < start || at > total) continue;
    grid.push(`<line class="${n === 1 ? 'grid' : 'minor'}" x1="${x(at)}" x2="${x(at)}" y1="${plot.top}" y2="${plot.bottom}"/>`);
    if (n === 1) {
      grid.push(`<text class="tick" x="${x(at)}" y="${plot.bottom + 18}" text-anchor="middle">${number(at)}</text>`);
    }
  }
}
grid.push(`<text class="tick" x="${(plot.left + plot.right) / 2}" y="${plot.bottom + 35}" text-anchor="middle">コミット</text>`);
const end = { x: x(total), y: y(lines) };

// 日付は日本時間で、年は皇紀
const day = (time) => new Date(time + 9 * 3600_000);
const monthDay = (time) => `${day(time).getUTCMonth() + 1}/${day(time).getUTCDate()}`;
const kouki = (time) => `${day(time).getUTCFullYear() + 660}/${monthDay(time)}`;
const dayNumber = (time) => Math.floor(day(time) / 86400_000);
const days = dayNumber(points.at(-1).time) - dayNumber(points[0].time) + 1;

// 桁が上がったところに点を打つ。左に書く場所がないときは、点だけにする
const milestones = [];
for (let power = 3; 10 ** power <= lines; power++) {
  const point = points.find((each) => each.lines >= 10 ** power);
  const at = { x: x(point.commits), y: y(10 ** power) };
  milestones.push(`<circle cx="${at.x}" cy="${at.y}" r="4" fill="#fff" stroke="#150b2e" stroke-width="2"/>`);
  if (at.x - plot.left > 112) {
    milestones.push(`<text class="mark" x="${at.x - 9}" y="${at.y - 5}" text-anchor="end">${monthDay(point.time)}、${number(point.commits)} 番目</text>`);
  }
}

// 何でできているか。色はフォルダーに付けるので、順位が変わっても変わらない
const COLORS = { bulk: '#c98500', relay: '#e0529c', projects: '#1f9bd6', apps: '#9a63f5', docs: '#1fa37a' };
const parts = Object.entries(COLORS).map(([name, color]) => ({ name, color, size: Math.max(folders.get(name) ?? 0, 0) }));
parts.push({ name: 'ほか', color: '#8b84a3', size: lines - parts.reduce((sum, part) => sum + part.size, 0) });
const BAR = { left: 30, width: 340, top: 160 };
let from = BAR.left;
const bar = parts.map(({ name, color, size }, index) => {
  const width = (size / Math.max(lines, 1)) * BAR.width;
  const left = BAR.left + (index % 3) * 118;
  const top = 200 + Math.floor(index / 3) * 24;
  const shape = `<rect x="${from.toFixed(1)}" y="${BAR.top}" width="${Math.max(width - 2, 0).toFixed(1)}" height="16" rx="3" fill="${color}"/>`;
  from += width;
  return `${shape}
<rect x="${left}" y="${top - 10}" width="11" height="11" rx="3" fill="${color}"/>
<text class="note" x="${left + 17}" y="${top}">${name} <tspan class="strong">${Math.round((size / Math.max(lines, 1)) * 100)}%</tspan></text>`;
});

// 配色は README の 100% ARTISANAL TOKENS バッジに合わせる
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">
<title id="title">リポジトリ全体の行数の推移（横軸はコミット数、両軸とも対数）。${number(total)} コミットで ${number(lines)} 行、必要な行は 0 行。足した行は ${number(plus)}、消した行は ${number(minus)}。内訳は ${parts.map(({ name, size }) => `${name} ${number(size)} 行`).join('、')}</title>
<defs>
<linearGradient id="velvet" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#090514"/><stop offset=".48" stop-color="#150b2e"/><stop offset="1" stop-color="#0b0f24"/></linearGradient>
<linearGradient id="border" x1="0" y1="0" x2="1" y2="1"><stop class="c1"/><stop class="c2" offset=".35"/><stop class="c3" offset=".7"/><stop class="c4" offset="1"/></linearGradient>
<linearGradient id="iris" gradientUnits="userSpaceOnUse" x1="${plot.left}" y1="0" x2="${plot.right}" y2="0"><stop stop-color="#fde68a"/><stop offset=".35" stop-color="#f472b6"/><stop offset=".7" stop-color="#a855f7"/><stop offset="1" stop-color="#38bdf8"/></linearGradient>
<linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="0" y1="${plot.top}" x2="0" y2="${plot.bottom}"><stop stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
<mask id="fading"><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#fade)"/></mask>
<linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="30" y1="0" x2="290" y2="0"><stop stop-color="#fde68a"/><stop offset=".5" stop-color="#f9a8d4"/><stop offset="1" stop-color="#93c5fd"/></linearGradient>
<linearGradient id="pearl" gradientUnits="userSpaceOnUse" x1="0" y1="62" x2="0" y2="100"><stop stop-color="#fff"/><stop offset=".6" stop-color="#f5f3ff"/><stop offset="1" stop-color="#ddd6fe"/></linearGradient>
<linearGradient id="stamp" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fde68a" stop-opacity=".24"/><stop offset=".5" stop-color="#ec4899" stop-opacity=".26"/><stop offset="1" stop-color="#8b5cf6" stop-opacity=".32"/></linearGradient>
<radialGradient id="violet"><stop stop-color="#c084fc" stop-opacity=".34"/><stop offset="1" stop-color="#c084fc" stop-opacity="0"/></radialGradient>
<radialGradient id="amber"><stop stop-color="#f59e0b" stop-opacity=".2"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></radialGradient>
<filter id="glow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
<clipPath id="card"><rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="20"/></clipPath>
</defs>
<style>
text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif; }
.kicker { fill: url(#gold); font-size: 15px; font-weight: 700; letter-spacing: .08em; }
.total { fill: url(#pearl); font-size: 35px; font-weight: 900; letter-spacing: .01em; }
.commits { font-size: 19px; font-weight: 800; }
.stamp { fill: #fef3c7; font-size: 14px; font-weight: 800; letter-spacing: .06em; }
.note { fill: #cfc6ea; font-size: 14px; }
.strong { fill: #fff; font-weight: 800; }
.mark { fill: #fff; font-size: 12.5px; font-weight: 700; paint-order: stroke; stroke: #150b2e; stroke-width: 3px; stroke-linejoin: round; }
.tick { fill: #b3a9d3; font-size: 13px; }
.grid { stroke: #fff; stroke-opacity: .2; }
.minor { stroke: #fff; stroke-opacity: .06; }
.axis { stroke: #fff; stroke-opacity: .24; }
.line { fill: none; stroke: url(#iris); stroke-width: 2.5; stroke-linejoin: round; }
.c1 { stop-color: #fde68a; }
.c2 { stop-color: #f472b6; }
.c3 { stop-color: #a855f7; }
.c4 { stop-color: #38bdf8; }
@keyframes iridescent {
  0%, 100% { stop-color: #fde68a; }
  25% { stop-color: #f472b6; }
  50% { stop-color: #a855f7; }
  75% { stop-color: #38bdf8; }
}
@media (prefers-reduced-motion: no-preference) { .c1, .c2, .c3, .c4 { animation: iridescent 8s linear infinite; } .c2 { animation-delay: -2s; } .c3 { animation-delay: -4s; } .c4 { animation-delay: -6s; } }
</style>
<g clip-path="url(#card)">
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#velvet)"/>
<ellipse cx="110" cy="50" rx="260" ry="170" fill="url(#violet)"/>
<ellipse cx="${WIDTH - 80}" cy="60" rx="240" ry="150" fill="url(#amber)"/>
</g>
<rect x="8.5" y="8.5" width="${WIDTH - 17}" height="${HEIGHT - 17}" rx="14" fill="none" stroke="#fff" stroke-opacity=".1"/>
<rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="20" fill="none" stroke="url(#border)" stroke-width="2.4"/>
<text class="kicker" x="30" y="46">リポジトリ全体の行数（両対数目盛）</text>
<text class="total" x="29" y="96"><tspan>${number(lines)} 行</tspan><tspan class="commits" dx="10">${number(total)} コミット</tspan></text>
<text class="note" x="30" y="133">足した <tspan class="strong">${number(plus)}</tspan><tspan dx="12">消した </tspan><tspan class="strong">${number(minus)}</tspan></text>
<rect x="274" y="114" width="96" height="28" rx="9" fill="url(#stamp)" stroke="url(#border)" stroke-width="1.4"/>
<text class="stamp" x="322" y="133" text-anchor="middle">必要な行 0</text>
${bar.join('\n')}
<text class="note" x="30" y="263">${kouki(points[0].time)} 〜 ${kouki(points.at(-1).time)}（<tspan class="strong">${number(days)}</tspan> 日）</text>
${grid.join('\n')}
<path d="${area}" fill="url(#iris)" mask="url(#fading)"/>
<path class="line" d="${line}" filter="url(#glow)" opacity=".7"/>
<path class="line" d="${line}"/>
<path transform="translate(${end.x} ${end.y})" d="M0-13C1-4 4-1 13 0C4 1 1 4 0 13C-1 4-4 1-13 0C-4-1-1-4 0-13Z" fill="#fff"/>
${milestones.join('\n')}
</svg>
`);
