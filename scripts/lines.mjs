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
const number = (value) => value.toLocaleString('en-US');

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
  grid.push(`<text class="tick" x="${plot.left - 10}" y="${y(value) + 4}" text-anchor="end">${number(value)}${power === 0 ? ' line' : ''}</text>`);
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
grid.push(`<text class="tick" x="${(plot.left + plot.right) / 2}" y="${plot.bottom + 35}" text-anchor="middle">commits on main (log-log)</text>`);
const end = { x: x(total), y: y(lines) };

// 日付は日本時間で、年は皇紀
const day = (time) => new Date(time + 9 * 3600_000);
const monthDay = (time) => `${day(time).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${day(time).getUTCDate()}`;
const kouki = (time) => `${monthDay(time)}, ${day(time).getUTCFullYear() + 660}`;
const ordinal = (value) => `${number(value)}${{ one: 'st', two: 'nd', few: 'rd', other: 'th' }[new Intl.PluralRules('en-US', { type: 'ordinal' }).select(value)]}`;
const plural = (value, unit) => (value === 1 ? unit : `${unit}s`);
const dayNumber = (time) => Math.floor(day(time) / 86400_000);
const days = dayNumber(points.at(-1).time) - dayNumber(points[0].time) + 1;

// 文字の幅は端末のフォントで変わるので、広めに見積もる
const widest = (text, size) => [...text].reduce((sum, letter) => sum + (letter < '\u0100' ? 0.71 : 1.04) * size, 0);

// 文字の虹。左から右へ、バッジと同じ金、桃、紫、青に移る。色は置いた場所で決まるので、行が違っても縦にそろう
// グラデーションで塗るとぼやけて見えることがあるので、1 文字ずつ 1 色で塗る
const RAINBOW = [[253, 230, 138], [249, 140, 196], [196, 140, 255], [86, 200, 250]];
const rainbow = (text, left, size, [from, to]) => {
  let at = left;
  return [...text].map((letter) => {
    const width = (letter < '\u0100' ? 0.6 : 1) * size;
    const place = Math.min(Math.max((at + width / 2 - from) / (to - from), 0), 1) * (RAINBOW.length - 1);
    const step = Math.min(Math.floor(place), RAINBOW.length - 2);
    const color = RAINBOW[step].map((value, channel) => Math.round(value + (RAINBOW[step + 1][channel] - value) * (place - step)));
    at += width;
    return letter === ' ' ? letter : `<tspan fill="rgb(${color.join(' ')})">${letter}</tspan>`;
  }).join('');
};
const totalSize = lines >= 1e6 ? 27 : 34;
const PANEL = [30, 340];
const unitAt = 37 + number(lines).length * 0.57 * totalSize;

// 桁が上がったところに点を打つ。左に書く場所がないときは、点だけにする
const milestones = [];
for (let power = 3; 10 ** power <= lines; power++) {
  const point = points.find((each) => each.lines >= 10 ** power);
  const at = { x: x(point.commits), y: y(10 ** power) };
  milestones.push(`<circle cx="${at.x}" cy="${at.y}" r="4" fill="#fff" stroke="#150b2e" stroke-width="2"/>`);
  const label = `${monthDay(point.time)}, ${ordinal(point.commits)}`;
  if (at.x - 9 - widest(label, 13) > plot.left) {
    milestones.push(`<text class="mark" x="${at.x - 9}" y="${at.y - 5}" text-anchor="end">${rainbow(label, at.x - 9 - widest(label, 11), 13, [plot.left, plot.right - 30])}</text>`);
  }
}

// 何でできているか。色は紫 1 色の濃淡で、フォルダーに付けるので、順位が変わっても変わらない
const COLORS = { bulk: '#f1e7ff', relay: '#d6b6fe', projects: '#bb86fb', apps: '#9f5cf2', docs: '#8040cf' };
const parts = Object.entries(COLORS).map(([name, color]) => ({ name, color, size: Math.max(folders.get(name) ?? 0, 0) }));
parts.push({ name: 'other', color: '#6035a0', size: lines - parts.reduce((sum, part) => sum + part.size, 0) });
const BAR = { left: 30, width: 340, top: 157 };
// 左側は 3 列にそろえる。幅の広いフォントでも、となりの列に届かない
const column = (index) => BAR.left + index * 108;
let from = BAR.left;
const bar = parts.map(({ name, color, size }, index) => {
  const width = (size / Math.max(lines, 1)) * BAR.width;
  const left = column(index % 3);
  const top = 198 + Math.floor(index / 3) * 24;
  const shape = `<rect x="${from.toFixed(1)}" y="${BAR.top}" width="${Math.max(width - 2, 0).toFixed(1)}" height="16" rx="3" fill="${color}"/>`;
  from += width;
  return `${shape}
<rect x="${left}" y="${top - 10}" width="11" height="11" rx="3" fill="${color}"/>
<text x="${left + 17}" y="${top}">${name} <tspan class="strong">${rainbow(`${Math.round((size / Math.max(lines, 1)) * 100)}%`, left + 22 + name.length * 8, 15, PANEL)}</tspan></text>`;
});

// 配色は README の 100% ARTISANAL TOKENS バッジに合わせる。線と帯は紫の濃淡だけを使う
// 文字は英語で、バッジと同じ 1 書体、3 サイズ。色もバッジから取り、見出しと数字は虹、説明と目盛は薄紫。ぼやけて見えるので、文字にグラデーションや縁取りを付けない
// 大きさは 2 倍で書き出して、README の側で幅を決める。小さい絵を引き伸ばされないようにするため
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH * 2}" height="${HEIGHT * 2}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">
<title id="title">Lines on the main branch over time (x: commits, both axes logarithmic). Other branches are not counted. Years are Japanese imperial (kōki), CE + 660. ${number(lines)} ${plural(lines, 'line')} in ${number(total)} ${plural(total, 'commit')} on main, 0 of them needed. ${number(plus)} added, ${number(minus)} removed. Made of ${parts.map(({ name, size }) => `${name} ${number(size)}`).join(', ')}</title>
<defs>
<linearGradient id="velvet" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#090514"/><stop offset=".48" stop-color="#150b2e"/><stop offset="1" stop-color="#12092a"/></linearGradient>
<linearGradient id="border" x1="0" y1="0" x2="1" y2="1"><stop class="c1"/><stop class="c2" offset=".35"/><stop class="c3" offset=".7"/><stop class="c4" offset="1"/></linearGradient>
<linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="0" y1="${plot.top}" x2="0" y2="${plot.bottom}"><stop stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
<mask id="fading"><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#fade)"/></mask>
<radialGradient id="violet"><stop stop-color="#c084fc" stop-opacity=".34"/><stop offset="1" stop-color="#c084fc" stop-opacity="0"/></radialGradient>
<clipPath id="card"><rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="20"/></clipPath>
</defs>
<style>
text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 15px; fill: #cfc6ea; }
.tick, .mark { font-size: 13px; }
.total, .strong, .mark, .title { font-weight: 700; }
.grid { stroke: #fff; stroke-opacity: .2; }
.minor { stroke: #fff; stroke-opacity: .06; }
.axis { stroke: #fff; stroke-opacity: .24; }
.line { fill: none; stroke: #bb86fb; stroke-width: 2.5; stroke-linejoin: round; }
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
</g>
<rect x="8.5" y="8.5" width="${WIDTH - 17}" height="${HEIGHT - 17}" rx="14" fill="none" stroke="#fff" stroke-opacity=".1"/>
<rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="20" fill="none" stroke="url(#border)" stroke-width="2.4"/>
<text class="title" x="30" y="44">${rainbow('Lines and commits, main branch only', 30, 14, [30, 285])}</text>
<text class="total" x="29" y="90" style="font-size:${totalSize}px">${rainbow(number(lines), 30, totalSize, PANEL)}<tspan font-size="15" dx="7">${rainbow(plural(lines, 'line'), unitAt, 14, PANEL)}</tspan></text>
<text class="tick" x="360" y="72" text-anchor="end">on main branch</text>
<text class="strong" x="360" y="90" text-anchor="end">${rainbow(`${number(total)} ${plural(total, 'commit')}`, 262, 15, PANEL)}</text>
${[['Added', plus], ['Removed', minus], ['Needed', 0]].map(([name, value], index) => `<text class="tick" x="${column(index)}" y="120">${name}</text>
<text class="strong" x="${column(index)}" y="140">${rainbow(number(value), column(index), 15, PANEL)}</text>`).join('\n')}
${bar.join('\n')}
<text x="30" y="250">${kouki(points[0].time)} – ${kouki(points.at(-1).time)} (<tspan class="strong">${rainbow(number(days), 228, 15, PANEL)}</tspan> ${plural(days, 'day')})</text>
<text class="tick" x="30" y="271">Years are Japanese imperial (kōki), CE + 660</text>
${grid.join('\n')}
<path d="${area}" fill="#bb86fb" mask="url(#fading)"/>
<path class="line" d="${line}" style="stroke-width:6;opacity:.2"/>
<path class="line" d="${line}"/>
<path transform="translate(${end.x} ${end.y})" d="M0-13C1-4 4-1 13 0C4 1 1 4 0 13C-1 4-4 1-13 0C-4-1-1-4 0-13Z" fill="#fff"/>
${milestones.join('\n')}
</svg>
`);
