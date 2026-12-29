#!/usr/bin/env node
// リポジトリ全体の行数の推移を SVG にする。`node scripts/lines.mjs > lines.svg`
// 行数は git の記録から計算します。価値のほうは計算できませんでした。

import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 ** 3 });

if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
  console.error('エラー: shallow clone では推移を計算できません。git fetch --unshallow してください');
  process.exit(1);
}

// main に入った順に、増減を足し上げる（バイナリは「-」なので数えない）
const points = [];
let lines = 0;
let time = 0;
for (const row of git('log', '--first-parent', '-m', '--no-renames', '--reverse', '--numstat', '--format=@%ct').split('\n')) {
  if (row.startsWith('@')) {
    time = Math.max(time, Number(row.slice(1)) * 1000); // 履歴の書き換えで時刻が前後しても、戻らない
    points.push({ time, lines });
  } else if (/^\d/.test(row)) {
    const [added, deleted] = row.split('\t');
    lines += Number(added) - Number(deleted);
    points.at(-1).lines = lines;
  }
}

const WIDTH = 760;
const HEIGHT = 300;
const plot = { left: 64, right: WIDTH - 28, top: 104, bottom: HEIGHT - 40 };
const number = (value) => value.toLocaleString('ja-JP');

const niceStep = (span, count) => {
  const raw = Math.max(span / count, 1);
  const unit = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].find((n) => n * unit >= raw) * unit;
};
const step = niceStep(Math.max(...points.map((point) => point.lines), 1), 3);
const top = Math.ceil(Math.max(...points.map((point) => point.lines), 1) / step) * step;
const start = points[0].time;
const span = Math.max(points.at(-1).time - start, 1);

const x = (at) => +(plot.left + ((at - start) / span) * (plot.right - plot.left)).toFixed(1);
const y = (value) => +(plot.bottom - (value / top) * (plot.bottom - plot.top)).toFixed(1);

// 次のコミットまで行数は変わらないので、階段状に描く
let line = `M${x(start)} ${y(points[0].lines)}`;
for (const point of points.slice(1)) line += `H${x(point.time)}V${y(point.lines)}`;
const area = `${line}V${plot.bottom}H${plot.left}Z`;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const JST = 9 * HOUR;
const tick = [HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 90 * DAY, 365 * DAY].find(
  (size) => span / size <= 7,
) ?? span / 5;
const label = (at) =>
  new Date(at).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    ...(tick < DAY ? { hour: 'numeric', minute: '2-digit' } : { month: 'numeric', day: 'numeric' }),
  });

const grid = [];
for (let value = 0; value <= top; value += step) {
  grid.push(`<line class="${value === 0 ? 'axis' : 'grid'}" x1="${plot.left}" x2="${plot.right}" y1="${y(value)}" y2="${y(value)}"/>`);
  grid.push(`<text class="tick" x="${plot.left - 10}" y="${y(value) + 4}" text-anchor="end">${number(value)}</text>`);
}
for (let at = Math.ceil((start + JST) / tick) * tick - JST; at <= start + span; at += tick) {
  if (x(at) < plot.left + 12 || x(at) > plot.right - 12) continue;
  grid.push(`<text class="tick" x="${x(at)}" y="${plot.bottom + 22}" text-anchor="middle">${label(at)}</text>`);
}

const day = new Date(points.at(-1).time).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });

process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title">
<title id="title">リポジトリ全体の行数の推移。${day} 時点で ${number(lines)} 行</title>
<style>
text { font-family: system-ui, "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif; }
.surface { fill: #fcfcfb; stroke: #e1e0d9; }
.total { fill: #0b0b0b; font-size: 34px; font-weight: 600; }
.note { fill: #52514e; font-size: 14px; }
.tick { fill: #6f6e68; font-size: 12px; }
.grid { stroke: #e1e0d9; }
.axis { stroke: #c3c2b7; }
.line { fill: none; stroke: #2a78d6; stroke-width: 2; stroke-linejoin: round; }
.area { fill: #2a78d6; opacity: .1; }
.end { fill: #2a78d6; stroke: #fcfcfb; stroke-width: 2; }
@media (prefers-color-scheme: dark) {
  .surface { fill: #1a1a19; stroke: #2c2c2a; }
  .total { fill: #fff; }
  .note { fill: #c3c2b7; }
  .tick { fill: #9b9a92; }
  .grid { stroke: #2c2c2a; }
  .axis { stroke: #383835; }
  .line { stroke: #3987e5; }
  .area { fill: #3987e5; }
  .end { fill: #3987e5; stroke: #1a1a19; }
}
</style>
<rect class="surface" x=".5" y=".5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6"/>
<text class="total" x="24" y="50">${number(lines)} 行</text>
<text class="note" x="24" y="76">リポジトリ全体の行数（${day} 時点）。このうち必要な行は 0 行です。</text>
${grid.join('\n')}
<path class="area" d="${area}"/>
<path class="line" d="${line}"/>
<circle class="end" cx="${x(points.at(-1).time)}" cy="${y(lines)}" r="5"/>
</svg>
`);
