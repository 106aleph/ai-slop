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
for (const row of git('log', '--first-parent', '-m', '--no-renames', '--reverse', '--numstat', '--format=@%H').split('\n')) {
  if (row.startsWith('@')) {
    points.push({ commits: countCommits(row.slice(1)), lines });
  } else if (/^\d/.test(row)) {
    const [added, deleted] = row.split('\t');
    lines += Number(added) - Number(deleted);
    points.at(-1).lines = lines;
  }
}

// グラフの枠は正方形。右の余白は、右端の星がはみ出さない幅
const SIDE = 450;
const plot = { left: 84, right: 84 + SIDE, top: 124, bottom: 124 + SIDE };
const WIDTH = plot.right + 36;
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
  grid.push(`<text class="tick" x="${plot.left - 10}" y="${y(value) + 4}" text-anchor="end">${number(value)}</text>`);
  // 片対数グラフ用紙の、だんだん詰まっていく細い線
  if (power < decades) for (let n = 2; n <= 9; n++) grid.push(rule(n * value, 'minor'));
}
// 横軸の線は 1〜9 の倍数すべてに引き、数字は 1、2、5 の倍数だけに付ける
const label = (at, text) =>
  grid.push(`<text class="tick" x="${x(at)}" y="${plot.bottom + 22}" text-anchor="middle">${text}</text>`);
for (let unit = 1; unit <= total; unit *= 10) {
  for (let n = 1; n <= 9; n++) {
    const at = n * unit;
    if (at <= start || at >= total) continue;
    grid.push(`<line class="${n === 1 ? 'grid' : 'minor'}" x1="${x(at)}" x2="${x(at)}" y1="${plot.top}" y2="${plot.bottom}"/>`);
    // 両端の数字と重なるものは省く
    if ([1, 2, 5].includes(n) && x(at) > plot.left + 50 && x(at) < plot.right - 40) label(at, number(at));
  }
}
label(start, `${number(start)} コミット`);
if (total > start) label(total, number(total));
const end = { x: x(total), y: y(lines) };

// 配色は README の 100% ARTISANAL TOKENS バッジに合わせる
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">
<title id="title">リポジトリ全体の行数の推移（横軸はコミット数、両軸とも対数）。${number(total)} コミットで ${number(lines)} 行、必要な行は 0 行</title>
<defs>
<linearGradient id="velvet" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#090514"/><stop offset=".48" stop-color="#150b2e"/><stop offset="1" stop-color="#0b0f24"/></linearGradient>
<linearGradient id="border" x1="0" y1="0" x2="1" y2="1"><stop class="c1"/><stop class="c2" offset=".35"/><stop class="c3" offset=".7"/><stop class="c4" offset="1"/></linearGradient>
<linearGradient id="iris" gradientUnits="userSpaceOnUse" x1="${plot.left}" y1="0" x2="${plot.right}" y2="0"><stop stop-color="#fde68a"/><stop offset=".35" stop-color="#f472b6"/><stop offset=".7" stop-color="#a855f7"/><stop offset="1" stop-color="#38bdf8"/></linearGradient>
<linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="0" y1="${plot.top}" x2="0" y2="${plot.bottom}"><stop stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
<mask id="fading"><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#fade)"/></mask>
<linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="30" y1="0" x2="290" y2="0"><stop stop-color="#fde68a"/><stop offset=".5" stop-color="#f9a8d4"/><stop offset="1" stop-color="#93c5fd"/></linearGradient>
<linearGradient id="pearl" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="0" y2="92"><stop stop-color="#fff"/><stop offset=".6" stop-color="#f5f3ff"/><stop offset="1" stop-color="#ddd6fe"/></linearGradient>
<linearGradient id="stamp" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fde68a" stop-opacity=".24"/><stop offset=".5" stop-color="#ec4899" stop-opacity=".26"/><stop offset="1" stop-color="#8b5cf6" stop-opacity=".32"/></linearGradient>
<radialGradient id="violet"><stop stop-color="#c084fc" stop-opacity=".34"/><stop offset="1" stop-color="#c084fc" stop-opacity="0"/></radialGradient>
<radialGradient id="amber"><stop stop-color="#f59e0b" stop-opacity=".2"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></radialGradient>
<filter id="glow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
<clipPath id="card"><rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="20"/></clipPath>
</defs>
<style>
text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif; }
.kicker { fill: url(#gold); font-size: 15px; font-weight: 700; letter-spacing: .08em; }
.total { fill: url(#pearl); font-size: 46px; font-weight: 900; letter-spacing: .01em; }
.commits { font-size: 28px; font-weight: 800; }
.stamp { fill: #fef3c7; font-size: 14px; font-weight: 800; letter-spacing: .06em; }
.tick { fill: #b3a9d3; font-size: 12px; }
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
<text class="kicker" x="30" y="40">リポジトリ全体の行数（両対数目盛）</text>
<text class="total" x="29" y="92"><tspan>${number(lines)} 行</tspan><tspan class="commits" dx="20">${number(total)} コミット</tspan></text>
<rect x="${WIDTH - 154}" y="20" width="124" height="32" rx="10" fill="url(#stamp)" stroke="url(#border)" stroke-width="1.4"/>
<text class="stamp" x="${WIDTH - 92}" y="41" text-anchor="middle">必要な行 0</text>
${grid.join('\n')}
<path d="${area}" fill="url(#iris)" mask="url(#fading)"/>
<path class="line" d="${line}" filter="url(#glow)" opacity=".7"/>
<path class="line" d="${line}"/>
<path transform="translate(${end.x} ${end.y})" d="M0-13C1-4 4-1 13 0C4 1 1 4 0 13C-1 4-4 1-13 0C-4-1-1-4 0-13Z" fill="#fff"/>
</svg>
`);
