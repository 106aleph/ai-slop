// 役満より下の演出。場面ごとに、絵も動きも違う。同じ絵は、ほかの場面では使わない。
// どの絵も、始まってからの秒数だけで決まる。光は強く点滅させない。動きを減らす設定では、still のところの絵を止めて見せる。
import { FONT, TURN, both, clamp, dice, disc, glow, mix, oval, out, over, range, span } from './yakuman.ts';

type Pen = CanvasRenderingContext2D;
/** 1 コマを描くのに要るもの。t は始まってからの秒数で、life は全部の長さ */
export interface Stage {
  pen: Pen; w: number; h: number; t: number; life: number;
  text: string; sub: string;
  /** 何番めか、何段めか、何人めか。場面ごとに決める */
  n: number;
  /** その人の席の色と、席の前 */
  color: string; x: number; y: number;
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

// ---- あがった瞬間。点数を出す前なので、字は書かない ----

/** 満貫: 金の波紋が、あちこちに落ちて重なる */
function ripples({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 6, (life - t) * 4);
  pen.globalCompositeOperation = 'lighter';
  const unit = Math.hypot(w, h);
  for (const i of range(Math.ceil(life / 0.16))) {
    const p = (t - i * 0.16) / 1.1;
    if (p <= 0 || p >= 1) continue;
    const [x, y] = i ? [dice(i * 3) * w, dice(i * 3 + 1) * h] : [w / 2, h * 0.44];
    for (const k of range(3)) {
      const q = p - k * 0.13;
      if (q <= 0) continue;
      pen.globalAlpha = show * (1 - p) * 0.9;
      pen.strokeStyle = ['#ffd93b', '#ff9a1f', '#fff6c8'][k]!;
      pen.lineWidth = (1 - p) * 18 + 1;
      pen.beginPath(); pen.ellipse(x, y, unit * 0.34 * out(q), unit * 0.2 * out(q), 0, 0, TURN); pen.stroke();
    }
    glow(pen, x, y, unit * 0.1 * (1 - p), '255 220 90', show);
  }
}
/** 跳満: 足もとから、光の柱が次々に跳ね上がる */
function pillars({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 6, (life - t) * 4);
  pen.globalCompositeOperation = 'lighter';
  const count = w < 620 ? 9 : 17;
  for (const i of range(count)) {
    const beat = (t * 1.15 + Math.abs(i - (count - 1) / 2) * -0.07 + 4) % 1;
    const tall = h * (0.35 + 0.75 * Math.sin(Math.min(1, beat * 1.15) * Math.PI));
    const [x, wide, hue] = [((i + 0.5) / count) * w, (w / count) * 0.7, (i / count) * 330 + t * 50];
    const shade = pen.createLinearGradient(0, h, 0, h - tall);
    shade.addColorStop(0, `hsl(${hue} 100% 62% / .85)`); shade.addColorStop(0.8, `hsl(${hue + 30} 100% 55% / .4)`); shade.addColorStop(1, `hsl(${hue + 30} 100% 60% / 0)`);
    pen.globalAlpha = show;
    pen.fillStyle = shade;
    pen.fillRect(x - wide / 2, h - tall, wide, tall);
    pen.fillStyle = '#ffffff';
    pen.globalAlpha = show * 0.8;
    pen.beginPath(); pen.ellipse(x, h - tall * 0.93, wide * 0.42, wide * 0.16, 0, 0, TURN); pen.fill();
  }
}
/** 倍満: 光の四角いトンネルを、奥へ突き抜ける */
function tunnel({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 6, (life - t) * 4);
  const [cx, cy] = [w / 2, h * 0.44];
  pen.globalCompositeOperation = 'lighter';
  const count = 16;
  for (const i of range(count)) {
    const deep = (i / count + t * 0.5) % 1;
    const size = Math.hypot(w, h) * 0.9 * deep ** 2.6;
    pen.save();
    pen.translate(cx, cy);
    pen.rotate(t * 0.35 + deep * 1.3);
    pen.globalAlpha = show * Math.min(1, deep * 2.4, (1 - deep) * 5);
    for (const [wide, light] of [[0.13, 50], [0.035, 86]] as const) { pen.strokeStyle = `hsl(${i * (720 / count)} 100% ${light}%)`; pen.lineWidth = size * wide + 1; pen.strokeRect(-size / 2, -size / 2, size, size); }
    pen.restore();
  }
  for (const i of range(50)) { const p = (dice(i) + t * (0.7 + dice(i + 90))) % 1; const a = dice(i + 200) * TURN; const r = Math.hypot(w, h) * 0.6 * p ** 2; pen.globalAlpha = show * p; pen.strokeStyle = '#ffffff'; pen.lineWidth = 1 + p * 3; pen.beginPath(); pen.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); pen.lineTo(cx + Math.cos(a) * r * 1.16, cy + Math.sin(a) * r * 1.16); pen.stroke(); }
}
/** 三倍満: 万華鏡。12 枚の鏡の中で、かけらが回る */
function mirrors({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 4, (life - t) * 4);
  const far = Math.hypot(w, h) * 0.62;
  pen.translate(w / 2, h * 0.44);
  pen.globalAlpha = show * 0.9;
  for (const k of range(12)) {
    pen.save();
    pen.rotate((k / 12) * TURN + t * 0.12);
    if (k % 2) { pen.rotate(TURN / 12); pen.scale(1, -1); }
    pen.beginPath(); pen.moveTo(0, 0); pen.arc(0, 0, far, 0, TURN / 12); pen.closePath(); pen.clip();
    pen.fillStyle = `hsl(${280 + Math.sin(t) * 60} 80% 16%)`;
    pen.fillRect(0, -far, far, far * 2);
    for (const i of range(13)) {
      const r = far * ((i + 0.5) / 13);
      const turn = t * (0.5 + dice(i)) * (i % 2 ? 1 : -1) + i;
      const a = (TURN / 24) * (1 + 0.9 * Math.sin(t * (0.4 + dice(i + 5) * 0.6) + i * 2));
      const size = far * (0.03 + 0.055 * dice(i + 9)) * (0.6 + i / 13);
      pen.save();
      pen.translate(Math.cos(a) * r, Math.sin(a) * r);
      pen.rotate(turn);
      pen.fillStyle = `hsl(${(i * 67 + t * 40) % 360} 95% ${52 + (i % 3) * 12}%)`;
      pen.beginPath();
      for (const c of range(3 + (i % 3))) { const b = (c / (3 + (i % 3))) * TURN; pen.lineTo(Math.cos(b) * size, Math.sin(b) * size); }
      pen.fill();
      pen.restore();
    }
    pen.restore();
  }
  glow(pen, 0, 0, far * 0.3, '255 255 255', show * (0.6 + 0.2 * Math.sin(t * 3)));
}

/** 満貫: 虹色のシャボン玉が、下からいっせいに昇る */
function bubbles({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 5, (life - t) * 4);
  const unit = Math.min(w, h);
  pen.globalCompositeOperation = 'lighter';
  for (const i of range(w < 620 ? 26 : 40)) {
    const r = unit * (0.04 + 0.13 * dice(i) ** 2);
    const y = h + r - ((t + dice(i + 5) * 1.6) * (0.35 + dice(i + 9) * 0.45) * h) % (h + r * 2);
    const x = dice(i + 20) * w + Math.sin(t * 1.4 + i) * r * 0.5;
    const film = pen.createConicGradient(t * 0.8 + i, x, y);
    for (const k of range(7)) film.addColorStop(k / 6, `hsl(${k * 60 + i * 40} 100% 62%)`);
    pen.globalAlpha = show * 0.22; pen.fillStyle = film;
    pen.beginPath(); pen.arc(x, y, r, 0, TURN); pen.fill();
    pen.globalAlpha = show * 0.95; pen.strokeStyle = film; pen.lineWidth = r * 0.13;
    pen.beginPath(); pen.arc(x, y, r * 0.93, 0, TURN); pen.stroke();
    oval(pen, x - r * 0.42, y - r * 0.45, r * 0.2, r * 0.1, '#ffffff', -0.7);
  }
}
/** 跳満: 虹色の幕が、空いっぱいにゆれる */
function curtain({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 4, (life - t) * 4);
  pen.globalCompositeOperation = 'lighter';
  const wide = w / 54;
  for (const row of range(3)) for (const i of range(56)) {
    const x = i * wide;
    const wave = Math.sin(i * 0.17 + t * (0.9 + row * 0.25) + row * 2) + 0.5 * Math.sin(i * 0.39 - t * 0.7);
    const foot = h * (0.5 + row * 0.2) + wave * h * 0.13;
    const tall = h * (0.55 + 0.12 * Math.sin(i * 0.5 + t * 1.6 + row));
    const hue = i * 5 + row * 110 + t * 45;
    const shade = pen.createLinearGradient(0, foot, 0, foot - tall);
    shade.addColorStop(0, `hsl(${hue} 100% 62% / 0)`); shade.addColorStop(0.07, `hsl(${hue} 100% 66% / .8)`); shade.addColorStop(1, `hsl(${hue + 80} 100% 50% / 0)`);
    pen.globalAlpha = show * (0.62 + 0.3 * Math.sin(i * 0.8 + t));
    pen.fillStyle = shade;
    pen.fillRect(x, foot - tall, wide + 1, tall);
  }
}
/** 倍満: 虹の帯が、真ん中へゆっくり渦を巻く */
function whirl({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 4, (life - t) * 4);
  const far = Math.hypot(w, h) * 0.62;
  pen.translate(w / 2, h * 0.44);
  pen.globalAlpha = show * 0.88;
  for (const arm of range(14)) {
    const edge = (turn: number) => range(25).map((i) => { const q = i / 24; const a = turn + t * 0.5 + 2.7 * (1 - q) ** 1.6; return [Math.cos(a) * far * q, Math.sin(a) * far * q] as const; });
    path(pen, [...edge((arm / 14) * TURN), ...edge(((arm + 1.04) / 14) * TURN).reverse()]);
    pen.fillStyle = `hsl(${(arm / 7) * 360 + t * 24} 100% ${arm % 2 ? 50 : 62}%)`;
    pen.fill();
  }
  glow(pen, 0, 0, far * 0.4, '255 255 255', show);
}
/** 三倍満: 虹色の花が、内から外へ、何重にも開く */
function corolla({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 4, (life - t) * 4);
  const far = Math.hypot(w, h) * 0.62;
  pen.translate(w / 2, h * 0.44);
  pen.globalAlpha = show * 0.92;
  pen.fillStyle = '#1a0638'; pen.fillRect(-w, -h, w * 2, h * 2);
  for (const ring of range(5).reverse()) {
    const p = out(span(t, ring * 0.12, 0.7 + ring * 0.12));
    if (!p) continue;
    const long = far * ((ring + 1) / 5) * p * (1 + 0.03 * Math.sin(t * 2 + ring));
    const count = 8 + ring * 2;
    for (const i of range(count)) {
      pen.save();
      pen.rotate((i / count) * TURN + (ring % 2 ? 1 : -1) * t * 0.1);
      const shade = pen.createLinearGradient(0, 0, long, 0);
      const hue = ring * 72 + t * 28;
      shade.addColorStop(0, `hsl(${hue + 40} 100% 40%)`); shade.addColorStop(0.7, `hsl(${hue} 100% 62%)`); shade.addColorStop(1, `hsl(${hue - 20} 100% 88%)`);
      pen.fillStyle = shade;
      const wide = long * 0.95 * Math.sin(Math.PI / count);
      pen.beginPath(); pen.moveTo(0, 0); pen.quadraticCurveTo(long * 0.6, -wide * 1.7, long, 0); pen.quadraticCurveTo(long * 0.6, wide * 1.7, 0, 0); pen.fill();
      pen.restore();
    }
  }
  glow(pen, 0, 0, far * 0.16, '255 245 190', show);
}
/** 役満: 画面いっぱいの虹が回って、輪が広がり、星がまたたく */
function wheel({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 5.5, (life - t) * 4);
  const [cx, cy, far] = [w / 2, h * 0.44, Math.hypot(w, h) * 0.62];
  pen.globalCompositeOperation = 'lighter';
  // 2 枚を逆に回して、重なりで色が流れるように見せる
  for (const [turn, repeat, alpha] of [[t / 1.5, 1, 0.5], [-t / 2.3, 3, 0.42]] as const) {
    const sweep = pen.createConicGradient(turn, cx, cy);
    for (const i of range(25)) sweep.addColorStop(i / 24, `hsl(${((i / 24) * 360 * repeat) % 360} 100% ${repeat > 1 && i % 2 ? 16 : 52}%)`);
    pen.globalAlpha = show * alpha; pen.fillStyle = sweep; pen.fillRect(0, 0, w, h);
  }
  for (const i of range(5)) { const grow = (t / 1.5 + i / 5) % 1; pen.globalAlpha = show * 0.9 * (1 - grow) * Math.min(1, grow * 6); for (const [width, light] of [[46, 50], [14, 70], [4, 92]] as const) { pen.lineWidth = width * (1 - grow * 0.6); pen.strokeStyle = `hsl(${i * 72 + t * 140} 100% ${light}%)`; pen.beginPath(); pen.arc(cx, cy, grow * far * 1.15, 0, TURN); pen.stroke(); } }
  for (const i of range(90)) { const size = (8 + dice(i) * 30) * Math.sin((t / (0.7 + dice(i + 1) * 1.1)) * Math.PI + i) ** 2; if (size < 1) continue; pen.globalAlpha = show; for (const turn of [0, Math.PI / 2]) oval(pen, dice(i + 300) * w, dice(i + 600) * h, size, size * 0.13, i % 3 ? '#ffffff' : `hsl(${i * 47} 100% 75%)`, turn); }
}
/** 役満: 虹の滝が、画面の幅いっぱいに流れ落ちる */
function cascade({ pen, w, h, t, life }: Stage) {
  const show = Math.min(1, t * 4, (life - t) * 4);
  const count = w < 620 ? 26 : 52;
  const wide = w / count;
  const front = h * 1.25 * out(span(t, 0, 0.8));
  for (const i of range(count)) {
    const foot = Math.min(h, front - dice(i) * h * 0.25);
    if (foot <= 0) continue;
    const hue = (i / count) * 320 + Math.sin(t * 0.8 + i * 0.2) * 24;
    pen.globalAlpha = show * 0.85;
    pen.fillStyle = `hsl(${hue} 100% ${46 + 12 * dice(i + 3)}%)`;
    pen.fillRect(i * wide, 0, wide + 1, foot);
    // 水の筋。速さが 1 本ずつ違う
    for (const k of range(3)) { const y = ((dice(i * 3 + k) + t * (0.7 + dice(i + k * 9) * 0.6)) % 1) * h * 1.3 - h * 0.2; const tall = h * (0.1 + 0.16 * dice(i + k)); pen.globalAlpha = show * 0.6; pen.fillStyle = `hsl(${hue + 12} 100% 84%)`; pen.fillRect((i + 0.2 + 0.25 * k) * wide, y, wide * 0.16, clamp((foot - y) / tall) * tall); }
  }
  // 滝つぼの、しぶき
  for (const i of range(60)) { const p = (dice(i) + t * (0.6 + dice(i + 2) * 0.5)) % 1; pen.globalAlpha = show * (1 - p) * clamp(t - 0.6) * 0.9; disc(pen, dice(i + 5) * w + (dice(i + 8) - 0.5) * p * 120, h - Math.sin(p * Math.PI) * h * 0.2 * dice(i + 4), 6 + 26 * p * dice(i + 6), '#ffffff'); }
}

// ---- 掛け声の 1 文字め、2 文字め ----

/** ツモ: 下から、自分で引き上げる */
function pull({ pen, w, h, t, life, text, n }: Stage) {
  const p = out(span(t, 0, 0.2));
  const size = Math.min(w * 0.4, h * 0.42, 300);
  const x = w / 2 + (n ? 1 : -1) * size * 0.52;
  pen.globalAlpha = clamp((life - t) * 8);
  const shade = pen.createLinearGradient(0, h, 0, h * 0.2);
  shade.addColorStop(0, 'rgb(90 220 255 / .8)'); shade.addColorStop(1, 'rgb(90 220 255 / 0)');
  pen.fillStyle = shade;
  pen.fillRect(x - size * 0.5, h * 0.2, size, h * 0.8);
  write(pen, text, x, mix(h * 1.3, h * 0.44, p), size, ['#ffffff', '#9df0ff', '#1b8fe0'], { edge: '#03142e' });
}
/** ロン: 斜めに斬る */
function slash({ pen, w, h, t, life, text, n }: Stage) {
  const way = n ? 1 : -1;
  const size = Math.min(w * 0.4, h * 0.42, 300);
  const far = Math.hypot(w, h);
  const run = out(span(t, 0, 0.1));
  pen.globalAlpha = clamp((life - t) * 8);
  pen.save();
  pen.translate(w / 2, h * 0.44);
  pen.rotate(way * 0.62);
  const thin = h * 0.05 * (1 - span(t, 0.08, life));
  path(pen, [[-far, 0], [mix(-far, 0, run), -thin], [mix(-far, far, run), 0], [mix(-far, 0, run), thin]]);
  pen.fillStyle = '#ffffff'; pen.fill();
  pen.strokeStyle = '#ff2038'; pen.lineWidth = 7; pen.stroke();
  pen.restore();
  const slip = size * 0.07 * out(span(t, 0.12, 0.3));
  for (const side of [-1, 1]) {
    pen.save();
    pen.translate(w / 2 + way * size * 0.52, h * 0.44);
    pen.rotate(way * 0.62);
    pen.beginPath(); pen.rect(-size * 2, side < 0 ? -size * 2 : 0, size * 4, size * 2); pen.clip();
    pen.translate(side * slip, 0);
    pen.rotate(-way * 0.62);
    write(pen, text, 0, 0, size, ['#ffffff', '#ffb0a0', '#e01030'], { edge: '#28000a' });
    pen.restore();
  }
}

// ---- 役を 1 つずつ。役の種類で、出し方が違う ----

/** 1 翻の役: 短冊が、糸でつるされて揺れる */
function strip({ pen, w, h, t, life, text, sub, n }: Stage) {
  const count = [...text].length;
  const tall = Math.min(h * 0.66, 540);
  const size = Math.min((tall * 0.74) / count, w * 0.24, 120);
  const wide = size * 1.55;
  const [paper, line] = ([['#ffd7e2', '#e0557d'], ['#d5ecff', '#3a86c8'], ['#fff1c4', '#d39a1c'], ['#dcf5d8', '#4da04a']] as const)[n % 4]!;
  pen.globalAlpha = clamp((life - t) * 7);
  pen.translate(w * (0.5 + (n % 2 ? 0.1 : -0.1)), -h * 0.06);
  pen.rotate(0.34 * Math.cos(t * 9) * Math.exp(-t * 3.4) * (n % 2 ? 1 : -1));
  pen.translate(0, -h * 0.9 * (1 - out(span(t, 0, 0.22))));
  const top = h * 0.14;
  pen.strokeStyle = '#f4f0e4'; pen.lineWidth = 3;
  pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(0, top + 14); pen.stroke();
  pen.fillStyle = 'rgb(0 0 0 / .35)'; pen.fillRect(-wide / 2 + 9, top + 12, wide, tall);
  pen.fillStyle = paper; pen.fillRect(-wide / 2, top, wide, tall);
  pen.strokeStyle = line; pen.lineWidth = 4; pen.strokeRect(-wide / 2 + 9, top + 9, wide - 18, tall - 18);
  disc(pen, 0, top + 20, 6, '#3a2a20');
  write(pen, text, 0, top + tall * 0.47, size, ['#2b1420', '#0e0610'], { edge: '', rim: '', up: true });
  seal(pen, sub, 0, top + tall * 0.91, Math.min(24, size * 0.4));
}
/** 2 翻からの役: 巻物が、左右へ開く */
function scroll({ pen, w, h, t, life, text, sub }: Stage) {
  const size = fit({ w, h } as Stage, text, 0.72, 0.22);
  const tall = size * 1.9;
  const wide = Math.min(w * 0.88, size * ([...text].length + 1.2));
  const open = out(span(t, 0.05, 0.4));
  const [cx, cy] = [w / 2, h * 0.44];
  pen.globalAlpha = Math.min(1, t * 14, (life - t) * 7);
  const half = (wide / 2) * open;
  pen.fillStyle = '#7b1022'; pen.fillRect(cx - half, cy - tall / 2, half * 2, tall);
  pen.fillStyle = '#d9a93a'; pen.fillRect(cx - half, cy - tall * 0.43, half * 2, tall * 0.86);
  pen.fillStyle = '#f8eed4'; pen.fillRect(cx - half, cy - tall * 0.4, half * 2, tall * 0.8);
  pen.save();
  pen.beginPath(); pen.rect(cx - half, cy - tall, half * 2, tall * 2); pen.clip();
  write(pen, text, cx, cy, size, ['#1a0d10', '#4a0a14'], { edge: '', rim: '' });
  pen.restore();
  for (const side of [-1, 1]) {
    const x = cx + side * half;
    const fat = size * 0.2;
    const shade = pen.createLinearGradient(x - fat, 0, x + fat, 0);
    shade.addColorStop(0, '#3a1408'); shade.addColorStop(0.45, '#c07a3c'); shade.addColorStop(1, '#2c0e06');
    pen.fillStyle = shade; pen.fillRect(x - fat / 2, cy - tall * 0.58, fat, tall * 1.16);
    pen.fillStyle = '#e8b93c'; for (const end of [-1, 1]) pen.fillRect(x - fat * 0.7, cy + end * tall * 0.58 - fat * 0.25, fat * 1.4, fat * 0.5);
  }
  if (open > 0.9) seal(pen, sub, cx, cy + tall * 0.7, Math.min(42, w * 0.07));
}
/** ドラ: 宝石が、翻の数だけ、回りながら出てくる */
function gems({ pen, w, h, t, life, text, sub, n }: Stage) {
  const count = Math.min(8, Math.max(1, n));
  const size = Math.min(w / (count + 1.2), h * 0.3, 190);
  pen.globalAlpha = clamp((life - t) * 7);
  for (const i of range(count)) {
    const p = over(span(t, i * 0.05, 0.28 + i * 0.05));
    if (p <= 0) continue;
    const [x, y] = [w / 2 + (i - (count - 1) / 2) * size * 1.06, h * 0.36 + Math.abs(i - (count - 1) / 2) * size * 0.1];
    const hue = [348, 205, 140, 275, 42, 180, 310, 20][i]!;
    const spin = Math.cos(t * 2.4 + i * 0.7);
    glow(pen, x, y, size * 0.8, '255 255 255', 0.3);
    pen.save();
    pen.translate(x, y);
    pen.scale(p, p);
    const r = size * 0.46;
    // 上の面と、下の尖り。横の位置をずらして、回っているように見せる
    const top = range(5).map((k) => (k / 4 - 0.5) * 2 * r);
    for (const k of range(4)) {
      const light = 46 + 26 * Math.sin(k * 1.9 + spin * 2.4);
      path(pen, [[top[k]! * 0.62, -r * 0.62], [top[k + 1]! * 0.62, -r * 0.62], [top[k + 1]!, -r * 0.18], [top[k]!, -r * 0.18]]);
      pen.fillStyle = `hsl(${hue} 92% ${light + 16}%)`; pen.fill();
      path(pen, [[top[k]!, -r * 0.18], [top[k + 1]!, -r * 0.18], [0, r]]);
      pen.fillStyle = `hsl(${hue} 92% ${light}%)`; pen.fill();
    }
    pen.strokeStyle = 'rgb(255 255 255 / .75)'; pen.lineWidth = 2;
    path(pen, [[-r * 0.62, -r * 0.62], [r * 0.62, -r * 0.62], [r, -r * 0.18], [0, r], [-r, -r * 0.18]]); pen.stroke();
    pen.restore();
  }
  const word = fit({ w, h } as Stage, text, 0.8, 0.16);
  write(pen, text, w / 2, h * 0.64, word * over(span(t, 0.1, 0.34)) + 0.01, ['#ffffff', '#bfe9ff', '#6a8cff'], { edge: '#0a0a3a' });
  seal(pen, sub, w / 2, h * 0.64 + word * 0.95, Math.min(40, w * 0.07));
}
/** 染め手: 太い刷毛が、画面を 3 回で塗りつぶす。n は、萬子、筒子、索子 */
function brush({ pen, w, h, t, life, text, sub, n }: Stage) {
  const [dark, main, light] = ([['#5c0512', '#d81e38', '#ff7a6a'], ['#06265e', '#1b6fd8', '#73c2ff'], ['#06401f', '#149a4a', '#8be88a']] as const)[n] ?? ['#2a0a4a', '#7a35c8', '#d0a0ff'];
  pen.globalAlpha = clamp((life - t) * 7);
  for (const i of range(3)) {
    const p = both(span(t, i * 0.11, 0.2 + i * 0.11));
    if (!p) continue;
    for (const k of range(16)) {
      const y = h * (0.14 + i * 0.22) + (k / 16) * h * 0.25;
      const long = w * (1.02 - dice(i * 20 + k) * 0.13) * p;
      pen.fillStyle = k % 5 === 2 ? light : k % 3 ? main : dark;
      pen.fillRect(i % 2 ? w - long : 0, y, long, h * 0.0165);
    }
  }
  const size = fit({ w, h } as Stage, text);
  pen.globalAlpha *= span(t, 0.26, 0.34);
  write(pen, text, w / 2, h * 0.46, size, ['#ffffff', '#ffffff'], { edge: dark, rim: '' });
  seal(pen, sub, w / 2, h * 0.46 + size * 0.95, Math.min(42, w * 0.07));
}

// ---- 満貫、跳満、倍満と上がる ----

const FLOORS = [['満貫', '#8a5a2c'], ['跳満', '#8f9dad'], ['倍満', '#d9a51e'], ['三倍満', '#c8243a'], ['数え役満', '#7a3fd0']] as const;
/** 昇格: 五重塔が、1 段ずつ積み上がる。n は、2 が満貫で、6 が数え役満 */
function pagoda({ pen, w, h, t, life, sub, n }: Stage) {
  const floor = Math.min(4, Math.max(0, n - 2));
  const tall = Math.min(h * 0.34, w * 0.5, 270);
  const base = Math.min(w * 0.62, tall * 2.1);
  pen.globalAlpha = Math.min(1, t * 8, (life - t) * 6);
  pen.fillStyle = 'rgb(16 8 40 / .72)';
  pen.fillRect(0, 0, w, h);
  glow(pen, w / 2, h * 0.44, h * 0.6, '255 190 90', 0.35);
  // 新しい段が、真ん中に来るように、塔ごと下がる
  const sink = both(span(t, 0, 0.2));
  const land = 0.3;
  const dent = t > land ? Math.sin((t - land) * 40) * 7 * Math.exp(-(t - land) * 9) : 0;
  for (const i of range(floor + 1)) {
    const [label, color] = FLOORS[i]!;
    const fresh = i === floor;
    const wide = base * (1 - i * 0.07);
    const y = h * 0.47 + (floor - i - (1 - sink)) * tall * 0.9 + (fresh ? -h * (1 - span(t, 0.12, land) ** 2) : dent);
    const x = w / 2;
    pen.fillStyle = '#3a1710'; pen.fillRect(x - wide * 0.4, y - tall * 0.24, wide * 0.8, tall * 0.62);
    pen.fillStyle = color; pen.fillRect(x - wide * 0.36, y - tall * 0.19, wide * 0.72, tall * 0.52);
    for (const side of [-1, 1]) { pen.fillStyle = '#c23a22'; pen.fillRect(x + side * wide * 0.4 - wide * 0.02, y - tall * 0.24, wide * 0.04, tall * 0.62); }
    // 反った屋根
    pen.fillStyle = '#20313a';
    pen.beginPath();
    pen.moveTo(x - wide * 0.3, y - tall * 0.52);
    pen.lineTo(x + wide * 0.3, y - tall * 0.52);
    pen.quadraticCurveTo(x + wide * 0.44, y - tall * 0.3, x + wide * 0.72, y - tall * 0.34);
    pen.lineTo(x + wide * 0.66, y - tall * 0.2);
    pen.lineTo(x - wide * 0.66, y - tall * 0.2);
    pen.lineTo(x - wide * 0.72, y - tall * 0.34);
    pen.quadraticCurveTo(x - wide * 0.44, y - tall * 0.3, x - wide * 0.3, y - tall * 0.52);
    pen.fill();
    pen.strokeStyle = '#e8c25a'; pen.lineWidth = 3; pen.stroke();
    write(pen, label, x, y + tall * 0.07, Math.min(tall * 0.4, (wide * 0.66) / [...label].length), ['#ffffff', '#fff0b8', '#ffc93c'], { edge: '#1a0606', rim: '' });
  }
  const dust = span(t, land, land + 0.6);
  if (dust && dust < 1) for (const i of range(22)) { const side = i % 2 ? 1 : -1; oval(pen, w / 2 + side * base * (0.4 + out(dust) * (0.2 + dice(i) * 0.7)), h * 0.47 + tall * 0.4 - dice(i + 9) * tall * 0.3 * dust, tall * 0.13 * (1 - dust), tall * 0.08 * (1 - dust), 'rgb(230 210 180 / .6)'); }
  if (t > land) seal(pen, sub, w / 2, h * 0.47 - tall * 0.72, Math.min(42, w * 0.07));
}

/** 役を数えるあいだの後ろ。金粉が、ゆっくり舞う。n が多いほど濃い */
function dust({ pen, w, h, t, life, n }: Stage) {
  for (const i of range(Math.min(6, n) * (w < 620 ? 9 : 18))) {
    const y = ((dice(i) - t * (0.02 + dice(i + 7) * 0.05)) % 1 + 1) % 1;
    const size = 2 + dice(i + 3) * 5;
    pen.globalAlpha = (0.35 + 0.6 * Math.sin(t * (0.8 + dice(i + 1)) + i) ** 2) * clamp(t * 2) * clamp((life - t) * 4);
    pen.fillStyle = i % 4 ? '#ffd76a' : '#fff6d0';
    pen.save();
    pen.translate(dice(i + 5) * w + Math.sin(t + i) * 14, y * h);
    pen.rotate(t * (dice(i) - 0.5) * 3 + i);
    pen.fillRect(-size, -size * 0.6, size * 2, size * 1.2);
    pen.restore();
  }
}

// ---- 点数の名前 ----

/** 満貫: 桜が、枝の先まで満開になる */
function bloom(v: Stage) {
  const { pen, w, h, t, text } = v;
  fill(v, '#8fc9ee', '#ffe3ea', '#ffc2d4');
  const unit = Math.min(w, h);
  const grow = (x: number, y: number, way: number, long: number, fat: number, deep: number, seed: number, start: number): void => {
    const [ex, ey] = [x + Math.cos(way) * long, y + Math.sin(way) * long];
    pen.strokeStyle = '#4a2a24'; pen.lineWidth = fat; pen.lineCap = 'round';
    pen.beginPath(); pen.moveTo(x, y); pen.lineTo(ex, ey); pen.stroke();
    if (deep < 3) {
      const p = over(span(t, start, start + 0.35));
      if (p > 0) for (const i of range(6)) { const [bx, by] = [mix(x, ex, 0.3 + dice(seed + i) * 0.8) + (dice(seed + i * 3) - 0.5) * unit * 0.13, mix(y, ey, 0.3 + dice(seed + i * 5) * 0.8) + (dice(seed + i * 7) - 0.5) * unit * 0.11]; disc(pen, bx, by, unit * (0.028 + 0.026 * dice(seed + i * 11)) * p, ['#ff9fbd', '#ffc4d6', '#ffe4ec'][i % 3]!); }
    }
    if (deep) for (const side of [-1, 1]) grow(ex, ey, way + side * (0.34 + dice(seed + side) * 0.3), long * 0.76, fat * 0.62, deep - 1, seed * 2 + side + 7, start + 0.07);
  };
  for (const side of [-1, 1]) { pen.save(); pen.translate(side < 0 ? 0 : w, h); pen.scale(-side, 1); grow(-unit * 0.03, unit * 0.06, -1.12, unit * 0.4, unit * 0.075, 4, 3, 0.05); pen.restore(); }
  for (const i of range(60)) { const fall = ((dice(i) + t * (0.1 + dice(i + 4) * 0.12)) % 1); oval(pen, ((dice(i + 8) + fall * 0.25) % 1) * w, fall * h, 7, 4, i % 2 ? '#ff8fb2' : '#fff0f4', t * 2 + i); }
  write(pen, text, w / 2, h * 0.46, fit(v, text, 0.8, 0.34) * Math.max(0.01, over(span(t, 0.4, 0.75))), ['#fff4f8', '#ff6f9c', '#c31650'], { edge: '#4a0820' });
}
/** 跳満: 鯉が、水しぶきを上げて跳ねる */
function carp(v: Stage) {
  const { pen, w, h, t, text } = v;
  const unit = Math.min(w, h);
  fill(v, '#052a4a', '#0c6a86', '#7fd6cf');
  const sea = h * 0.74;
  const jump = span(t, 0.08, 1.25);
  const at = (p: number) => ({ x: w / 2 + (p - 0.5) * Math.min(w * 1.05, unit * 1.9), y: sea + unit * 0.2 - Math.sin(clamp(p) * Math.PI) * (sea - h * 0.02) });
  const size = fit(v, text, 0.8, 0.32);
  write(pen, text, w / 2, h * 0.48 - unit * 0.16 * Math.sin(span(t, 0.55, 0.95) * Math.PI), size * out(span(t, 0.5, 0.65)) + 0.01, ['#ffffff', '#ffe28a', '#ff7a1a'], { edge: '#04203a' });
  if (jump < 1) {
    const spots = range(20).map((i) => ({ i, ...at(jump - i * 0.0125), r: unit * 0.085 * Math.sin(Math.PI * (0.16 + 0.8 * (i / 19))) ** 0.8 * (i > 15 ? 0.6 : 1) }));
    const [tail, before] = [spots[19]!, spots[16]!];
    const way = Math.atan2(tail.y - before.y, tail.x - before.x);
    for (const side of [-1, 1]) { path(pen, [[before.x, before.y], [tail.x + Math.cos(way + side * 0.5) * unit * 0.15, tail.y + Math.sin(way + side * 0.5) * unit * 0.15], [tail.x + Math.cos(way) * unit * 0.05, tail.y + Math.sin(way) * unit * 0.05]]); pen.fillStyle = '#ff7448'; pen.fill(); }
    for (const { i, x, y, r } of [...spots].reverse()) disc(pen, x, y, r, [2, 3, 4, 8, 9, 10, 14, 15].includes(i) ? '#f2401f' : '#fff6ec');
    const head = spots[1]!;
    disc(pen, head.x, head.y - head.r * 0.3, unit * 0.013, '#14080a');
  }
  for (const [start, side] of [[0.12, -1], [1.0, 1]] as const) {
    const p = t - start;
    if (p <= 0) continue;
    for (const i of range(44)) { const a = -Math.PI / 2 + (dice(i + side * 9) - 0.5) * 1.5; const fast = unit * (0.7 + dice(i + 30) * 1.1); const y = sea + Math.sin(a) * fast * p + unit * 1.5 * p * p; if (y < sea + 20) disc(pen, w / 2 + side * Math.min(w * 0.44, unit * 0.8) + Math.cos(a) * fast * p, y, 3 + dice(i + 60) * 8, i % 3 ? '#d8fbff' : '#8be4f0'); }
  }
  for (const k of range(4)) {
    pen.fillStyle = ['#2aa6b4', '#1787a0', '#0d6386', '#08456a'][k]!;
    pen.beginPath(); pen.moveTo(0, h);
    for (const i of range(33)) pen.lineTo((i / 32) * w, sea + k * h * 0.065 + Math.sin(i * 0.62 + t * (2.4 - k * 0.3) + k * 2) * h * 0.016);
    pen.lineTo(w, h); pen.fill();
  }
}
/** 倍満: 同じ字が両側から来て、ぶつかって、倍の大きさになる */
function twin(v: Stage) {
  const { pen, w, h, t, text } = v;
  const meet = 0.5;
  const p = span(t, 0.08, meet) ** 2;
  const after = span(t, meet, meet + 0.3);
  const size = fit(v, text, 0.86, 0.4);
  for (const side of [-1, 1]) {
    pen.save();
    pen.beginPath(); pen.rect(side < 0 ? 0 : w / 2, 0, w / 2, h); pen.clip();
    pen.fillStyle = side < 0 ? '#a90f2a' : '#123c9c'; pen.fillRect(0, 0, w, h);
    // 青海波。左右で、逆へ流れる
    const r = Math.min(w, h) * 0.085;
    for (let row = Math.ceil(h / (r * 0.5)) + 1; row >= 0; row--) for (let col = -2; col < w / 2 / (r * 2) + 2; col++) {
      const x = w / 2 + side * (col * r * 2 + (row % 2 ? r : 0) + ((t * r * 1.6) % (r * 2)));
      for (const [k, part] of [1, 0.72, 0.44].entries()) disc(pen, x, h - row * r * 0.5 + r, r * part, side < 0 ? ['#ff8a72', '#a90f2a', '#ff5a50'][k]! : ['#7fb8ff', '#123c9c', '#4a8cff'][k]!);
    }
    pen.fillStyle = 'rgb(0 0 0 / .32)'; pen.fillRect(0, 0, w, h);
    pen.restore();
    if (p < 1) write(pen, text, w / 2 + side * (1 - p) * w * 0.8, h * 0.46, size * 0.5, side < 0 ? ['#fff', '#ff9a8a'] : ['#fff', '#8ac0ff'], { edge: '#08020e' });
  }
  if (!after) return;
  // ぶつかったところから、金のひびが縦に開いて、波は両端に残る
  const gap = w * 0.38 * out(after);
  const gold = pen.createLinearGradient(w / 2 - gap, 0, w / 2 + gap, 0);
  gold.addColorStop(0, '#b06a00'); gold.addColorStop(0.5, '#ffe98a'); gold.addColorStop(1, '#b06a00');
  const edge = range(13).map((i) => ({ y: (i / 12) * h, off: (i % 2 ? 1 : -1) * w * 0.03 * (1 - after) }));
  path(pen, [...edge.map(({ y, off }) => [w / 2 - gap + off, y] as const), ...[...edge].reverse().map(({ y, off }) => [w / 2 + gap + off, y] as const)]);
  pen.fillStyle = gold; pen.fill();
  for (const i of range(2)) { const big = out(span(t, meet + i * 0.12, meet + 0.9 + i * 0.12)); pen.strokeStyle = `rgb(140 40 0 / ${0.6 * (1 - big)})`; pen.lineWidth = 20 * (1 - big) + 1; pen.strokeRect(w / 2 - w * 0.6 * big, h * 0.46 - h * 0.6 * big, w * 1.2 * big, h * 1.2 * big); }
  write(pen, text, w / 2, h * 0.46, size * (0.5 + 0.5 * over(after)), ['#fff8d8', '#ff5a2a', '#8c0a1e'], { edge: '#2a0606' });
}
/** 三倍満: 3 つの星が 1 列に重なって、日食になる */
function eclipse(v: Stage) {
  const { pen, w, h, t, text } = v;
  const unit = Math.min(w, h);
  const [cx, cy, r] = [w / 2, h * 0.45, unit * 0.33];
  const meet = 1.15;
  const p = both(span(t, 0.05, meet));
  const ring = out(span(t, meet, meet + 0.5));
  fill(v, '#05030f', '#140a2e', '#05030f');
  for (const i of range(90)) disc(pen, dice(i) * w, dice(i + 100) * h, 0.8 + dice(i + 200) * 1.6, `rgb(255 255 255 / ${0.3 + 0.6 * Math.sin(t * (1 + dice(i)) + i) ** 2})`);
  if (ring) {
    // コロナ。長さの違う光が、ゆらぐ
    pen.save();
    pen.globalCompositeOperation = 'lighter';
    glow(pen, cx, cy, r * 2.6, '255 190 120', ring * 0.8);
    for (const i of range(64)) { const a = (i / 64) * TURN + t * 0.04; const long = r * (1.25 + 0.95 * dice(i) * (0.8 + 0.2 * Math.sin(t * 2 + i))) * ring; path(pen, [[cx + Math.cos(a - 0.035) * r * 0.97, cy + Math.sin(a - 0.035) * r * 0.97], [cx + Math.cos(a) * long, cy + Math.sin(a) * long], [cx + Math.cos(a + 0.035) * r * 0.97, cy + Math.sin(a + 0.035) * r * 0.97]]); pen.fillStyle = `rgb(255 ${190 + dice(i) * 60} ${150 + dice(i + 4) * 100} / .55)`; pen.fill(); }
    pen.restore();
  }
  for (const [i, color] of ['#ffb638', '#d8452e', '#0a0616'].entries()) {
    const a = (i / 3) * TURN - Math.PI / 2 + (1 - p) * 2.2;
    const far = Math.hypot(w, h) * 0.5 * (1 - p);
    disc(pen, cx + Math.cos(a) * far, cy + Math.sin(a) * far, r * (1 + 0.01 * (2 - i)), color);
  }
  // 重なった瞬間に、ふちの 1 点だけが光る
  const gem = span(t, meet, meet + 0.15) * (1 - span(t, meet + 0.5, meet + 1.1));
  glow(pen, cx + r * 0.72, cy - r * 0.7, unit * 0.34, '255 250 235', gem);
  if (ring) { pen.globalAlpha *= ring; write(pen, text, cx, cy, fit(v, text, 0.86, 0.3), ['#ffffff', '#ffd9a0', '#ff8a3c'], { edge: '#1a0610', rim: '#3a0a1a' }); }
}
/** 役満: 金屏風が、1 枚ずつ開く */
function screen(v: Stage) {
  const { pen, w, h, t, text } = v;
  const count = 6;
  const one = w / count;
  fill(v, '#1c0408', '#3a0a10');
  for (const i of range(count)) {
    const p = out(span(t, Math.abs(i - 2.5) * 0.09, 0.4 + Math.abs(i - 2.5) * 0.09));
    if (p <= 0) continue;
    const lean = (i % 2 ? 1 : -1) * h * 0.035;
    const [left, right] = [w / 2 + (i - 3) * one * p, w / 2 + (i - 2) * one * p];
    const [a, b] = [h * 0.06 + Math.max(0, lean), h * 0.06 + Math.max(0, -lean)];
    path(pen, [[left, a], [right, b], [right, h - b], [left, h - a]]);
    const shade = pen.createLinearGradient(left, 0, right, 0);
    shade.addColorStop(0, i % 2 ? '#fff0a8' : '#c98a14'); shade.addColorStop(1, i % 2 ? '#c98a14' : '#fff0a8');
    pen.fillStyle = shade; pen.fill();
    pen.strokeStyle = '#2a0c08'; pen.lineWidth = Math.max(4, w * 0.006); pen.stroke();
  }
  // 雲の形の金箔を、屏風の上に散らす
  for (const i of range(7)) { const x = w * dice(i + 1) + t * 6; const y = h * (i % 2 ? 0.17 + dice(i) * 0.08 : 0.76 + dice(i) * 0.1); for (const k of range(4)) oval(pen, x + k * w * 0.035, y + (k % 2) * 9, w * 0.05, h * 0.02, `rgb(255 246 200 / ${0.5 * span(t, 0.4, 0.8)})`); }
  write(pen, text, w / 2, h * 0.47, fit(v, text, 0.86, 0.36) * (1 + 1.6 * (1 - out(span(t, 0.45, 0.62)))) * (t > 0.45 ? 1 : 0.001), ['#ff4a3a', '#b00018', '#4a0008'], { edge: '#1a0206', rim: '#fff3c0' });
}

/** 場面と絵の組。1 つの絵は、1 つの場面だけで使う */
export const SCENES = {
  糸: { still: 0.4, draw: thread }, 蛍: { still: 0.5, draw: fireflies }, 流れ星: { still: 0.4, draw: meteor }, 蝶: { still: 0.6, draw: butterfly }, 霜: { still: 0.6, draw: frost },
  提灯: { still: 0.6, draw: lanterns }, 障子: { still: 0.7, draw: shoji }, 虹の橋: { still: 0.7, draw: bow },
  立直: { still: 0.6, draw: stick }, 放銃: { still: 0.3, draw: glass },
  波紋: { still: 0.5, draw: ripples }, シャボン玉: { still: 0.6, draw: bubbles }, 光の柱: { still: 0.5, draw: pillars }, 虹の幕: { still: 0.5, draw: curtain }, 虹の穴: { still: 0.5, draw: tunnel }, 虹の渦: { still: 0.5, draw: whirl },
  万華鏡: { still: 0.5, draw: mirrors }, 虹の花: { still: 0.6, draw: corolla }, 虹の輪: { still: 0.5, draw: wheel }, 虹の滝: { still: 0.6, draw: cascade },
  ツモ: { still: 0.6, draw: pull }, ロン: { still: 0.6, draw: slash },
  短冊: { still: 0.7, draw: strip }, 巻物: { still: 0.7, draw: scroll }, 宝石: { still: 0.7, draw: gems }, 刷毛: { still: 0.7, draw: brush },
  昇格: { still: 0.7, draw: pagoda }, 金粉: { still: 0.5, draw: dust },
  満貫: { still: 0.8, draw: bloom }, 跳満: { still: 0.8, draw: carp }, 倍満: { still: 0.8, draw: twin }, 三倍満: { still: 0.8, draw: eclipse }, 役満: { still: 0.8, draw: screen },
} as const satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;
/** 点数の名前の絵で、画面を全部塗るもの */
export const FULL: readonly string[] = ['満貫', '跳満', '倍満', '三倍満', '役満'];

/** 何種類かある場面。どれが出るかは、そのたびに変わる */
export const OMENS: readonly SceneName[] = ['糸', '蛍', '流れ星', '蝶', '霜'];
export const SURES: readonly SceneName[] = ['提灯', '障子', '虹の橋'];
/** あがった瞬間に、画面全体を光らせる絵。満貫から役満まで、段ごとに違う。字は書かない */
export const GLOWS: Readonly<Record<number, readonly SceneName[]>> = { 2: ['波紋', 'シャボン玉'], 3: ['光の柱', '虹の幕'], 4: ['虹の穴', '虹の渦'], 5: ['万華鏡', '虹の花'], 6: ['虹の輪', '虹の滝'] };
/** 前と同じものは選ばない */
export const pick = (from: readonly SceneName[], last: SceneName | undefined, random = Math.random): SceneName => { const rest = from.filter((name) => name !== last); return rest[Math.floor(random() * rest.length)]!; };

/** 役の出し方 */
export const styleOf = (yaku: string, han: number): SceneName => yaku.includes('ドラ') ? '宝石' : yaku.endsWith('一色') ? '刷毛' : han > 1 ? '巻物' : '短冊';
