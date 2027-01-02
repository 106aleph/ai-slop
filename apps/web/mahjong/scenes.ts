// 役満より下の演出。場面ごとに、絵も動きも違う。同じ絵は、ほかの場面では使わない。
// どの絵も、始まってからの秒数だけで決まる。光は強く点滅させない。動きを減らす設定では、still のところの絵を止めて見せる。
import { isRed, kindOf } from './tiles.ts';

const FONT = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';
const TURN = Math.PI * 2;
const clamp = (t: number) => Math.min(1, Math.max(0, t));
/** a 秒から b 秒までを、0 から 1 にする */
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const out = (t: number) => 1 - (1 - clamp(t)) ** 4;
const both = (t: number) => { const p = clamp(t); return p * p * (3 - 2 * p); };
/** 少し行きすぎてから、戻って止まる */
const over = (t: number) => { const p = clamp(t) - 1; return 1 + 2.7 * p ** 3 + 1.7 * p ** 2; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 番号で決まる、0 から 1 のでたらめ */
const dice = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** ぼんやりした光。color は「255 200 80」のように書く */
function glow(pen: Pen, x: number, y: number, r: number, color: string, alpha: number) {
  if (alpha <= 0 || r <= 0) return;
  const light = pen.createRadialGradient(x, y, 0, x, y, r);
  for (const [stop, part] of [[0, 1], [0.35, 0.5], [1, 0]] as const) light.addColorStop(stop, `rgb(${color} / ${clamp(alpha) * part})`);
  pen.fillStyle = light;
  pen.fillRect(x - r, y - r, r * 2, r * 2);
}
function disc(pen: Pen, x: number, y: number, r: number, color: string) { pen.fillStyle = color; pen.beginPath(); pen.arc(x, y, Math.max(0, r), 0, TURN); pen.fill(); }
function oval(pen: Pen, x: number, y: number, rx: number, ry: number, color: string, turn = 0) { pen.fillStyle = color; pen.beginPath(); pen.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), turn, 0, TURN); pen.fill(); }

type Pen = CanvasRenderingContext2D;
/** 1 コマを描くのに要るもの。t は始まってからの秒数で、life は全部の長さ */
export interface Stage {
  pen: Pen; w: number; h: number; t: number; life: number;
  text: string; sub: string;
  /** 何番めか、何段めか、何人めか。場面ごとに決める */
  n: number;
  /** その人の席の色と、席の前 */
  color: string; x: number; y: number;
  /** あがり牌の絵 */
  tile?: HTMLCanvasElement | undefined;
  /** 同時にあがった人の、席の場所と色 */
  seats?: readonly { x: number; y: number; color: string }[] | undefined;
}
interface Scene { /** 止めて見せるときの、終わりまでの割合 */ still: number; draw(stage: Stage): void }

/** 太い字。up なら、縦に書く */
function write(pen: Pen, text: string, x: number, y: number, size: number, colors: readonly string[], { edge = '#14040a', rim = '#ffffff', up = false }: { edge?: string; rim?: string; up?: boolean } = {}) {
  pen.save();
  pen.translate(x, y);
  pen.font = `900 ${size}px ${FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.lineJoin = 'round';
  const shade = pen.createLinearGradient(0, -size / 2, 0, size / 2);
  for (const [i, color] of colors.entries()) shade.addColorStop(i / Math.max(1, colors.length - 1), color);
  const letters = up ? [...text] : [text];
  for (const [i, letter] of letters.entries()) {
    pen.save();
    if (up) pen.translate(0, (i - (letters.length - 1) / 2) * size * 1.04);
    if (up && letter === 'ー') pen.rotate(Math.PI / 2);
    for (const [line, color] of [[0.2, edge], [0.1, rim], [0.04, edge]] as const) if (color) { pen.lineWidth = size * line; pen.strokeStyle = color; pen.strokeText(letter, 0, 0); }
    pen.fillStyle = shade;
    pen.fillText(letter, 0, 0);
    pen.restore();
  }
  pen.restore();
}
/** 横に書いて、幅に収まる大きさ */
const fit = ({ w, h }: Stage, text: string, wide = 0.9, tall = 0.26) => Math.min((w * wide) / Math.max(1, [...text].length * 1.04), h * tall, 220);
/** 画面を全部塗る */
function fill({ pen, w, h }: Stage, ...colors: string[]) {
  const shade = pen.createLinearGradient(0, 0, 0, h);
  for (const [i, color] of colors.entries()) shade.addColorStop(i / Math.max(1, colors.length - 1), color);
  pen.fillStyle = shade;
  pen.fillRect(0, 0, w, h);
}
function path(pen: Pen, points: readonly (readonly [number, number])[]) { pen.beginPath(); for (const [x, y] of points) pen.lineTo(x, y); pen.closePath(); }
/** 赤い判子。翻数などの、小さな字を入れる */
function seal(pen: Pen, text: string, x: number, y: number, size: number) {
  if (!text) return;
  pen.save();
  pen.font = `900 ${size}px ${FONT}`;
  const wide = pen.measureText(text).width + size * 0.7;
  pen.fillStyle = '#c8102e';
  pen.beginPath(); pen.roundRect(x - wide / 2, y - size * 0.75, wide, size * 1.5, size * 0.25); pen.fill();
  pen.fillStyle = '#fff6e6';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text, x, y + size * 0.04);
  pen.restore();
}

// ---- あがる前 ----

/** 先バレ: 光の糸が 1 本、手元まで降りて、水面のように波が立つ */
function thread({ pen, w, h, t, life }: Stage) {
  const [x, foot] = [w / 2, h * 0.84];
  const drop = out(span(t, 0, 0.3));
  const show = clamp((life - t) * 4);
  pen.globalAlpha = show;
  for (const [wide, color] of [[9, 'rgb(140 220 255 / .25)'], [2, '#ffffff']] as const) { pen.fillStyle = color; pen.fillRect(x - wide / 2, 0, wide, foot * drop); }
  for (const i of range(3)) {
    const p = span(t, 0.28 + i * 0.16, 1 + i * 0.16);
    if (!p) continue;
    pen.globalAlpha = show * (1 - p);
    pen.strokeStyle = '#bfefff';
    pen.lineWidth = 3;
    pen.beginPath(); pen.ellipse(x, foot, w * 0.45 * out(p), h * 0.07 * out(p), 0, 0, TURN); pen.stroke();
  }
  glow(pen, x, foot * drop, 70, '200 240 255', show);
}

/** 先バレ: 蛍が、暗がりから手元に集まる */
function fireflies({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 4, (life - t) * 4);
  const p = both(span(t, 0, life * 0.75));
  for (const i of range(26)) {
    const a = dice(i) * TURN + t * (1.2 + dice(i + 3) * 1.6);
    const far = Math.hypot(w, h) * (0.12 + 0.42 * dice(i + 6)) * (1 - p * 0.86);
    const [x, y] = [w / 2 + Math.cos(a) * far, h * (0.5 + 0.32 * p) + Math.sin(a * 1.3 + i) * far * 0.55];
    pen.globalAlpha = show * (0.45 + 0.55 * Math.sin(t * 3 + i * 2) ** 2);
    glow(pen, x, y, 26 + dice(i + 9) * 22, '190 255 90', 0.9);
    disc(pen, x, y, 3, '#fbffd8');
  }
}
/** 先バレ: 星が 1 つ、尾を引いて、斜めに流れる */
function meteor({ pen, w, h, t, life }: Stage) {
  const p = both(span(t, 0, 0.85));
  const at = (q: number) => [mix(w * 1.1, w * 0.08, q), mix(-h * 0.05, h * 0.66, q ** 1.25)] as const;
  pen.globalAlpha = clamp((life - t) * 4);
  for (const i of range(70)) { const q = p - i * 0.0075; if (q <= 0) break; const [x, y] = at(q); disc(pen, x, y, 9 * (1 - i / 70) + 0.5, `hsl(${205 + i * 1.6} 100% ${92 - i * 0.5}% / ${(1 - i / 70) * 0.8})`); }
  const [x, y] = at(p);
  if (p < 1) glow(pen, x, y, 90, '200 230 255', 1);
  // 通ったあとに、小さな星が残って、またたく
  for (const i of range(22)) { const q = i / 22; if (q > p) break; const [sx, sy] = at(q); const size = 9 * Math.sin(clamp((t - q * 0.85) / 0.7) * Math.PI); const [cx, cy] = [sx + (dice(i) - 0.5) * 90, sy + (dice(i + 7) - 0.5) * 90]; if (size > 0.3) for (const turn of [0, Math.PI / 2]) oval(pen, cx, cy, size, size * 0.16, '#ffffff', turn); }
}
/** 先バレ: 光る蝶が、手元から 1 匹だけ飛び立つ */
function butterfly({ pen, w, h, t, life }: Stage) {
  const p = span(t, 0, life);
  const unit = Math.min(w, h) * 0.15;
  const at = (q: number) => [w / 2 + Math.sin(q * 5.4) * w * 0.24, mix(h * 0.9, h * 0.2, out(q * 0.75))] as const;
  const [x, y] = at(p);
  pen.globalAlpha = Math.min(1, t * 6, (life - t) * 4);
  for (const i of range(26)) { const q = p - i * 0.018; if (q <= 0) break; const [dx, dy] = at(q); disc(pen, dx + (dice(i) - 0.5) * 34, dy + i * 1.6, 2.6 * (1 - i / 26), '#a9e4ff'); }
  glow(pen, x, y, unit * 1.7, '90 170 255', 0.8);
  pen.translate(x, y);
  pen.rotate(Math.cos(p * 5.4) * 0.45);
  const flap = 0.3 + 0.7 * Math.abs(Math.cos(t * 9));
  for (const side of [-1, 1]) {
    pen.save();
    pen.scale(side * flap, 1);
    const shade = pen.createRadialGradient(0, 0, 0, 0, 0, unit);
    shade.addColorStop(0, '#f4feff'); shade.addColorStop(0.5, '#58b8ff'); shade.addColorStop(1, '#3b48e8');
    pen.fillStyle = shade;
    pen.beginPath(); pen.moveTo(0, 0); pen.bezierCurveTo(unit * 0.3, -unit, unit * 1.1, -unit * 0.9, unit * 0.85, -unit * 0.2); pen.bezierCurveTo(unit * 0.75, 0, unit * 0.3, unit * 0.08, 0, 0); pen.fill();
    pen.beginPath(); pen.moveTo(0, 0); pen.bezierCurveTo(unit * 0.7, unit * 0.05, unit * 0.75, unit * 0.6, unit * 0.4, unit * 0.72); pen.bezierCurveTo(unit * 0.15, unit * 0.66, unit * 0.05, unit * 0.3, 0, 0); pen.fill();
    pen.restore();
  }
  oval(pen, 0, 0, unit * 0.045, unit * 0.3, '#10163c');
}
/** 先バレ: 画面のふちから、霜の枝が伸びる */
function frost({ pen, w, h, t, life }: Stage) {
  pen.globalAlpha = clamp((life - t) * 3);
  pen.strokeStyle = '#dff6ff';
  pen.lineCap = 'round';
  const unit = Math.min(w, h);
  const grow = (x: number, y: number, way: number, long: number, deep: number, start: number): void => {
    const p = out(span(t, start, start + 0.35));
    if (!p) return;
    const [ex, ey] = [x + Math.cos(way) * long * p, y + Math.sin(way) * long * p];
    pen.lineWidth = deep * 1.5 + 0.8;
    pen.beginPath(); pen.moveTo(x, y); pen.lineTo(ex, ey); pen.stroke();
    if (deep) for (const k of [0.45, 0.8]) for (const side of [-1, 1]) grow(mix(x, ex, k), mix(y, ey, k), way + side * Math.PI / 3, long * 0.42, deep - 1, start + 0.16 * k + 0.05);
  };
  for (const i of range(4)) { const [x, y] = [i % 2 ? w : 0, i > 1 ? h : 0]; for (const k of [-0.42, 0, 0.42]) grow(x, y, Math.atan2(h / 2 - y, w / 2 - x) + k, unit * (k ? 0.36 : 0.5), 2, Math.abs(k) * 0.2); }
}

/** 確定の先バレ: 提灯が、下から浮かんでくる。高い手ほど、数が多い。字は、真ん中の 1 つにだけ書く */
function lanterns({ pen, w, h, t, life, text, sub, n }: Stage) {
  const leave = span(t, life - 0.35, life);
  pen.globalAlpha = 1 - leave;
  const big = Math.min(h * 0.62, w * 0.95);
  const lamp = (x: number, y: number, tall: number, label: string, lit: number) => {
    const wide = tall * 0.56;
    glow(pen, x, y, tall * 1.1, '255 140 50', 0.55 * lit);
    const body = pen.createRadialGradient(x, y, 0, x, y, tall * 0.55);
    body.addColorStop(0, '#fff0b8'); body.addColorStop(0.55, '#ff9a3c'); body.addColorStop(1, '#c92a12');
    pen.fillStyle = body;
    pen.beginPath(); pen.ellipse(x, y, wide / 2, tall * 0.44, 0, 0, TURN); pen.fill();
    pen.strokeStyle = 'rgb(120 20 0 / .35)';
    pen.lineWidth = Math.max(1, tall * 0.006);
    for (const i of range(9)) { const up = (i - 4) / 5; pen.beginPath(); pen.ellipse(x, y + up * tall * 0.44, (wide / 2) * Math.sqrt(1 - up * up), tall * 0.018, 0, 0, Math.PI); pen.stroke(); }
    pen.fillStyle = '#1c0d08';
    for (const side of [-1, 1]) pen.fillRect(x - wide * 0.27, y + side * tall * 0.43 - tall * 0.03, wide * 0.54, tall * 0.06);
    if (label) write(pen, label, x, y, Math.min((tall * 0.74) / [...label].length, wide * 0.62), ['#3a0508', '#14020a'], { edge: 'rgb(255 240 190 / .7)', rim: '', up: true });
  };
  const sides = Math.max(0, n - 2) * 2;
  for (const i of range(sides)) {
    const side = i % 2 ? 1 : -1;
    const far = Math.floor(i / 2) + 1;
    const rise = out(span(t, 0.15 + i * 0.09, 1 + i * 0.09));
    lamp(w / 2 + side * (big * 0.2 + far * Math.min(w * 0.17, big * 0.34)) + Math.sin(t * 1.7 + i) * 7, mix(h * 1.25, h * (0.36 + 0.13 * dice(i + 2)), rise) - t * 9, big * (0.44 - far * 0.07), '', 0.8);
  }
  const rise = out(span(t, 0, 0.7));
  const y = mix(h * 1.4, h * 0.44, rise) + Math.sin(t * 2) * 5;
  lamp(w / 2, y, big, text, 1);
  seal(pen, sub, w / 2, y + big * 0.53, Math.min(38, w * 0.07));
}

/** 確定の先バレ: 障子が左右に開いて、金の光の中に字がある */
function shoji({ pen, w, h, t, life, text, sub, n }: Stage) {
  pen.globalAlpha = Math.min(1, t * 8, (life - t) * 4);
  const open = both(span(t, 0.2, 0.75)) * 0.84;
  const light = pen.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, Math.hypot(w, h) * 0.55);
  light.addColorStop(0, '#fffbe0'); light.addColorStop(0.45, '#ffcf55'); light.addColorStop(1, '#a8560a');
  pen.fillStyle = light; pen.fillRect(0, 0, w, h);
  // 高い手ほど、奥の光の筋が多い
  for (const i of range(n * 4)) { const a = (i / (n * 4)) * TURN + t * 0.1; const far = Math.hypot(w, h); path(pen, [[w / 2, h * 0.46], [w / 2 + Math.cos(a) * far, h * 0.46 + Math.sin(a) * far], [w / 2 + Math.cos(a + 0.07) * far, h * 0.46 + Math.sin(a + 0.07) * far]]); pen.fillStyle = 'rgb(255 255 255 / .3)'; pen.fill(); }
  const size = fit({ w, h } as Stage, text, 0.62, 0.24);
  write(pen, text, w / 2, h * 0.46, size, ['#8c1010', '#4a0610'], { edge: '#fff6d0', rim: '' });
  seal(pen, sub, w / 2, h * 0.46 + size * 1.05, Math.min(38, w * 0.07));
  for (const side of [-1, 1]) {
    pen.save();
    pen.translate(w / 2 + side * (w / 4 + open * w / 2), h / 2);
    pen.fillStyle = '#fbf6e6'; pen.fillRect(-w / 4, -h / 2, w / 2, h);
    pen.strokeStyle = '#4a2c18';
    pen.lineWidth = 6;
    for (const i of range(4)) { pen.beginPath(); pen.moveTo((i - 1.5) * w * 0.125, -h / 2); pen.lineTo((i - 1.5) * w * 0.125, h / 2); pen.stroke(); }
    for (const i of range(8)) { pen.beginPath(); pen.moveTo(-w / 4, (i - 3.5) * h * 0.125); pen.lineTo(w / 4, (i - 3.5) * h * 0.125); pen.stroke(); }
    pen.lineWidth = 18; pen.strokeRect(-w / 4, -h / 2, w / 2, h);
    pen.restore();
  }
}
/** 確定の先バレ: 雲の海に、大きな虹がかかる */
function bow({ pen, w, h, t, life, text, sub, n }: Stage) {
  pen.globalAlpha = Math.min(1, t * 8, (life - t) * 4);
  fill({ pen, w, h } as Stage, '#2a62c8', '#8fd0ff', '#fff0d8');
  const r = Math.min(w * 0.56, h * 0.74);
  const ground = Math.min(h * 0.86, h * 0.5 + r * 0.72);
  const drawn = both(span(t, 0.05, 0.8));
  const fat = r * (0.03 + n * 0.007);
  for (const i of range(7)) { pen.strokeStyle = ['#ff4d6d', '#ff9a2e', '#ffe34d', '#3ddc84', '#35c4ff', '#4a6bff', '#a05bff'][i]!; pen.lineWidth = fat * 1.1; pen.beginPath(); pen.arc(w / 2, ground, r - i * fat, Math.PI, Math.PI + Math.PI * drawn); pen.stroke(); }
  const size = fit({ w, h } as Stage, text, 0.72, 0.22) * Math.max(0.01, over(span(t, 0.35, 0.7)));
  write(pen, text, w / 2, h * 0.5, size, ['#ffffff', '#fff3a8', '#ffa52e'], { edge: '#123a80' });
  seal(pen, sub, w / 2, h * 0.5 + size * 0.95, Math.min(38, w * 0.07));
  pen.fillStyle = '#ffffff'; pen.fillRect(0, ground + h * 0.13, w, h);
  for (const row of range(3)) for (const i of range(12)) disc(pen, ((i + dice(i + row * 20)) / 11) * w * 1.1 - w * 0.05 + Math.sin(t * 0.7 + row * 2) * 16, ground + h * (0.03 + row * 0.055), Math.hypot(w, h) * (0.045 + 0.025 * dice(i + row * 9)), ['#d5e8fb', '#ecf5ff', '#ffffff'][row]!);
}

/** 立直: 席の色の丸に、点棒が飛んできて突き刺さり、丸が割れる。前に立直した人の分も、いっしょに並ぶ */
function stick({ pen, w, h, t, life, text, sub, n, color, x, y }: Stage) {
  const [cx, cy] = [w / 2, h * 0.44];
  const unit = Math.min(w, h);
  const land = 0.26;
  const gone = span(t, life - 0.3, life);
  pen.globalAlpha = 1 - gone;
  const r = Math.max(0, unit * 0.36 * over(span(t, 0, 0.24)));
  const split = out(span(t, land, land + 0.5));
  const tilt = -0.16;
  for (const side of [-1, 1]) {
    pen.save();
    pen.translate(cx, cy);
    pen.rotate(tilt);
    pen.translate(side * unit * 0.07 * split, side * unit * 0.045 * split);
    pen.fillStyle = color;
    pen.beginPath(); pen.arc(0, 0, r, side < 0 ? Math.PI : 0, side < 0 ? TURN : Math.PI); pen.fill();
    pen.restore();
  }
  for (const i of range(Math.min(4, n)).reverse()) {
    const p = i ? 1 : out(span(t, 0, land));
    const long = Math.min(w * 0.92, unit * 1.5);
    const fat = long * 0.05;
    pen.save();
    pen.translate(mix(x, cx, p), mix(y, cy + i * fat * 2.6 + (i ? unit * 0.16 : 0), p));
    pen.rotate(tilt + (1 - p) * 9);
    pen.globalAlpha = (1 - gone) * (i ? 0.75 * split : 1);
    pen.fillStyle = 'rgb(0 0 0 / .45)'; pen.beginPath(); pen.roundRect(-long / 2 + 5, -fat / 2 + 8, long, fat, fat / 2); pen.fill();
    pen.fillStyle = '#fbf7ea'; pen.beginPath(); pen.roundRect(-long / 2, -fat / 2, long, fat, fat / 2); pen.fill();
    pen.fillStyle = '#d9d0b8'; pen.fillRect(-long / 2 + fat / 2, fat * 0.24, long - fat, fat * 0.12);
    disc(pen, 0, 0, fat * 0.34, '#d5001c');
    pen.restore();
  }
  // 突き刺さったところから、火花が棒に沿って走る
  const spark = span(t, land, land + 0.45);
  if (spark && spark < 1) for (const i of range(26)) { const way = (i % 2 ? 0 : Math.PI) + tilt + (dice(i) - 0.5) * 0.9; const far = unit * (0.3 + dice(i + 40) * 0.8) * out(spark); pen.globalAlpha = 1 - spark; pen.strokeStyle = i % 3 ? '#fff3b0' : '#ffffff'; pen.lineWidth = 3; pen.beginPath(); pen.moveTo(cx + Math.cos(way) * far * 0.8, cy + Math.sin(way) * far * 0.8); pen.lineTo(cx + Math.cos(way) * far, cy + Math.sin(way) * far); pen.stroke(); }
  pen.globalAlpha = (1 - gone) * span(t, land, land + 0.08);
  const size = Math.min(unit * 0.34, 210);
  write(pen, text, cx, cy - size * 0.72 + size * 0.1 * (1 - split), size, ['#ffffff', '#ffe9a8', '#ffb020'], { edge: '#2a0008' });
  seal(pen, sub, cx, cy + unit * 0.27, Math.min(42, w * 0.07));
}

/** 放銃: 画面が、ガラスのようにひび割れて、字が落ちる */
function glass({ pen, w, h, t, life, text }: Stage) {
  const [cx, cy] = [w / 2, h * 0.42];
  const far = Math.hypot(w, h) * 0.62;
  const fall = span(t, life - 0.4, life);
  const spread = out(span(t, 0, 0.12));
  const rays = 15;
  const at = (ray: number, ring: number): readonly [number, number] => { const k = ((ray % rays) + rays) % rays; const a = ((ray + (dice(k * 7) - 0.5) * 0.7) / rays) * TURN; const r = ring ? far * [0, 0.12, 0.3, 0.58, 1.1][ring]! * (0.8 + 0.4 * dice(k * 5 + ring)) * spread : 0; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
  for (const ring of range(4)) for (const ray of range(rays)) {
    const seed = ring * 31 + ray;
    pen.save();
    pen.globalAlpha = 1 - fall;
    pen.translate(0, fall ** 2 * h * (0.3 + dice(seed)));
    path(pen, ring ? [at(ray, ring), at(ray + 1, ring), at(ray + 1, ring + 1), at(ray, ring + 1)] : [at(ray, 0), at(ray, 1), at(ray + 1, 1)]);
    pen.fillStyle = `rgb(${dice(seed) > 0.5 ? '190 215 240' : '10 14 30'} / ${0.1 + dice(seed + 3) * 0.28})`;
    pen.fill();
    pen.strokeStyle = 'rgb(235 245 255 / .8)';
    pen.lineWidth = ring < 2 ? 2.5 : 1.3;
    pen.stroke();
    pen.restore();
  }
  const size = fit({ w, h } as Stage, text, 0.7);
  for (const [i, letter] of [...text].entries()) {
    const slip = both(span(t, 0.35 + i * 0.15, life));
    pen.save();
    pen.globalAlpha = 1 - fall;
    pen.translate(cx + (i - 0.5) * size * 1.06, cy + slip * h * 0.12 * (1 + i));
    pen.rotate(slip * (i ? 0.38 : -0.2));
    write(pen, letter, 0, 0, size, ['#dfe5ec', '#8a93a0', '#4b525e'], { edge: '#0c0e16' });
    pen.restore();
  }
}

// ---- あがった瞬間。あがり牌に向けて、光を集める。x と y は牌の真ん中、n は牌の幅 ----
// 点数を出す前なので、字は書かない。画面を塗りつぶさず、卓が透けて見えるようにする。牌は、この上に重なる

/** 出はじめと終わりを、なめらかにする */
/** 牌から、画面のいちばん遠い角まで */

// ---- 2 人、3 人が、同じ 1 枚で同時にロンした。x と y は牌の真ん中、n は牌の幅 ----

/** #rrggbb を、glow に渡す形にする */
const tint = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).join(' ');
/** あがり牌の写しが、それぞれの席へ飛んでいく。ふちは、席の色 */
function share({ pen, x, y, n, tile, seats = [] }: Stage, p: number, show: number) {
  if (p <= 0) return;
  for (const seat of seats) {
    const [tx, ty] = [mix(x, seat.x, both(p)), mix(y, seat.y, both(p)) - Math.sin(p * Math.PI) * n * 0.6];
    const wide = n * mix(0.95, 0.6, p);
    pen.save();
    pen.globalAlpha = show;
    pen.strokeStyle = seat.color; pen.lineWidth = n * 0.14; pen.lineCap = 'round';
    pen.beginPath(); pen.moveTo(x, y); pen.lineTo(tx, ty); pen.stroke();
    pen.translate(tx, ty);
    pen.rotate(Math.sin(p * Math.PI) * (seat.x < x ? -0.5 : 0.5));
    pen.shadowColor = seat.color; pen.shadowBlur = 26;
    pen.fillStyle = seat.color;
    pen.beginPath(); pen.roundRect(-wide * 0.58, -wide * 0.77, wide * 1.16, wide * 1.54, wide * 0.12); pen.fill();
    pen.shadowBlur = 0;
    if (tile) pen.drawImage(tile, -wide / 2, -wide * 0.6875, wide, wide * 1.375);
    pen.restore();
  }
}
/** ダブロン: 2 人の席から、太い稲妻が同時に走って、牌を挟んで押し合い、牌が 2 枚に割れる */
function clash(v: Stage) {
  const { pen, t, life, x, y, n, seats = [] } = v;
  const show = Math.min(1, t * 8, (life - t) * 4);
  const hit = 0.42;
  const run = out(span(t, 0.08, hit));
  const push = span(t, hit, 1.15);
  for (const [k, seat] of seats.entries()) {
    const [dx, dy] = [x - seat.x, y - seat.y];
    const far = Math.hypot(dx, dy) || 1;
    const fade = show * (1 - span(t, 1.2, 1.5));
    pen.save();
    glow(pen, seat.x, seat.y, n * 1.8, tint(seat.color), fade * 0.8);
    const wild = Math.min(n, far * 0.32);
    for (const strand of [4, 3, 2, 1, 0]) for (const [fat, color] of strand ? [[n * 0.14, seat.color]] as const : [[n * 0.34, seat.color], [n * 0.1, '#ffffff']] as const) {
      pen.globalAlpha = fade * (strand ? 0.75 : 1); pen.strokeStyle = color; pen.lineWidth = fat * (strand ? 0.5 : 1); pen.lineJoin = 'round';
      pen.beginPath();
      // 1 秒に 8 回ほど、形が変わる
      for (const i of range(15)) { const q = (i / 14) * run; const off = i && i < 14 ? (dice(i * 7 + strand * 31 + k * 97 + Math.floor(t * 8) * 13) - 0.5) * wild * (strand ? 1.5 : 0.7) : 0; pen.lineTo(seat.x + dx * q - (dy / far) * off, seat.y + dy * q + (dx / far) * off); }
      pen.stroke();
    }
    // 押し合って、牌の前で、半分ずつの円が光る
    if (push) { const a = Math.atan2(-dy, -dx); for (const ring of range(3)) { const q = (t * 1.6 + ring / 3) % 1; pen.globalAlpha = fade * (1 - q); pen.strokeStyle = seat.color; pen.lineWidth = n * 0.16 * (1 - q) + 2; pen.beginPath(); pen.arc(x, y, n * (0.9 + q * 2.4), a - Math.PI * 0.44, a + Math.PI * 0.44); pen.stroke(); } }
    pen.restore();
  }
  if (push) { pen.save(); pen.globalCompositeOperation = 'lighter'; for (const i of range(56)) { const q = (dice(i) + t * 1.8) % 1; const a = dice(i + 30) * TURN; pen.globalAlpha = show * (1 - q) * (1 - span(t, 1.2, 1.5)); disc(pen, x + Math.cos(a) * n * 3.4 * q, y + Math.sin(a) * n * 3.4 * q, n * 0.07 * (1 - q) + 1, seats[i % Math.max(1, seats.length)]?.color ?? '#ffffff'); } pen.restore(); }
  share(v, span(t, 1.2, 1.65), show);
}
/** 三家和: 3 つの光が、牌のまわりを回りながら迫って、三つ巴になる。三角につながって引き合ったあと、牌に吸い込まれて、流れる */
function trinity(v: Stage) {
  const { pen, w, h, t, life, x, y, n, seats = [] } = v;
  const show = Math.min(1, t * 8, (life - t) * 4);
  const lock = 1.35;
  const p = both(span(t, 0, lock));
  const fall = span(t, 2.1, 2.45) ** 2;
  const gone = 1 - span(t, 2.38, 2.5);
  const near = Math.min(w, h) * 0.34 * (1 - fall);
  const spot = (k: number, q: number) => {
    const seat = seats[k]!;
    const a = Math.atan2(seat.y - y, seat.x - x) + (k * TURN / 3 - TURN / 2 + Math.PI - Math.atan2(seat.y - y, seat.x - x)) * q + q * TURN * 1.5 + Math.max(0, t - lock) * 2.2;
    const r = mix(Math.hypot(seat.x - x, seat.y - y), near, q);
    return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const;
  };
  pen.save();
  glow(pen, x, y, near * 1.9, '255 235 190', show * p * 0.7);
  pen.lineCap = 'round';
  for (const [k, { color }] of seats.entries()) {
    // 尾を引いて、回りこむ
    for (const [fat, paint, alpha] of [[0.62, color, 0.3], [0.36, color, 1], [0.09, '#ffffff', 1]] as const) {
      pen.globalAlpha = show * gone * alpha; pen.strokeStyle = paint; pen.lineWidth = n * fat;
      pen.beginPath(); for (const i of range(41)) pen.lineTo(...spot(k, Math.max(0, p - 0.17 * (1 - i / 40)))); pen.stroke();
    }
    const [hx, hy] = spot(k, p);
    pen.globalAlpha = show * gone;
    disc(pen, hx, hy, n * 0.32, color);
    disc(pen, hx, hy, n * 0.17, '#ffffff');
  }
  const tied = out(span(t, lock, lock + 0.25));
  if (tied) {
    const tips = seats.map((_, k) => spot(k, 1));
    for (const [fat, paint] of [[0.3, 'rgb(255 190 60 / .45)'], [0.1, '#fff6c8']] as const) { pen.globalAlpha = show * gone; pen.strokeStyle = paint; pen.lineWidth = n * fat; for (const [k, a] of tips.entries()) { const b = tips[(k + 1) % tips.length]!; pen.beginPath(); pen.moveTo(...a); pen.lineTo(mix(a[0], b[0], tied), mix(a[1], b[1], tied)); pen.stroke(); } }
    // 3 色の光が、牌から扇に広がる
    for (const i of range(18)) { const a = (i / 18) * TURN + t * 0.5; const far = Math.hypot(w, h) * tied; pen.globalAlpha = show * gone * 0.3; pen.fillStyle = seats[i % Math.max(1, seats.length)]?.color ?? '#ffffff'; path(pen, [[x, y], [x + Math.cos(a - 0.07) * far, y + Math.sin(a - 0.07) * far], [x + Math.cos(a + 0.07) * far, y + Math.sin(a + 0.07) * far]]); pen.fill(); }
  }
  // 誰のものにもならず、3 色の輪になって、消える
  const end = span(t, 2.45, 2.95);
  if (end) for (const [k, { color }] of seats.entries()) { pen.globalAlpha = show * (1 - end); pen.strokeStyle = color; pen.lineWidth = n * 0.2 * (1 - end) + 1; pen.beginPath(); pen.arc(x, y, n * (0.8 + out(end) * (2.2 + k * 0.7)), 0, TURN); pen.stroke(); }
  pen.restore();
}

/** 場面と絵の組。1 つの絵は、1 つの場面だけで使う */
export const SCENES = {
  糸: { still: 0.4, draw: thread }, 蛍: { still: 0.5, draw: fireflies }, 流れ星: { still: 0.4, draw: meteor }, 蝶: { still: 0.6, draw: butterfly }, 霜: { still: 0.6, draw: frost },
  提灯: { still: 0.6, draw: lanterns }, 障子: { still: 0.7, draw: shoji }, 虹の橋: { still: 0.7, draw: bow },
  立直: { still: 0.6, draw: stick }, 放銃: { still: 0.3, draw: glass },
  挟み撃ち: { still: 0.44, draw: clash }, 三つ巴: { still: 0.55, draw: trinity },
} as const satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

/** 何種類かある場面。どれが出るかは、そのたびに変わる */
export const OMENS: readonly SceneName[] = ['糸', '蛍', '流れ星', '蝶', '霜'];
export const SURES: readonly SceneName[] = ['提灯', '障子', '虹の橋'];
/** 前と同じものは選ばない */
export const pick = (from: readonly SceneName[], last: SceneName | undefined, random = Math.random): SceneName => { const rest = from.filter((name) => name !== last); return rest[Math.floor(random() * rest.length)]!; };

export type PrizeName = '東' | '南' | '西' | '北' | '白' | '發' | '中' | '一萬' | '一筒' | '一索' | '赤五' | '萬子' | '筒子' | '索子';
/** あがり牌の演出。字牌と、一萬、一筒、一索、赤い五は 1 枚ずつ違う。ほかは、牌の数だけ、のぼり、輪、竹が出る。絵ではなく、卓の中で動く（prizes.ts と theatre.ts） */
export const prizeOf = (tile: number): { scene: PrizeName; n: number } => {
  const kind = kindOf(tile);
  if (kind > 26) return { scene: (['東', '南', '西', '北', '白', '發', '中'] as const)[kind - 27]!, n: 1 };
  const [suit, n] = [Math.floor(kind / 9), (kind % 9) + 1];
  if (isRed(tile)) return { scene: '赤五', n };
  return { scene: (n > 1 ? ['萬子', '筒子', '索子'] as const : ['一萬', '一筒', '一索'] as const)[suit]!, n };
};
