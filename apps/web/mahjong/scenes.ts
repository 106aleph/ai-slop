// 役満より下の演出。場面ごとに、絵も動きも違う。同じ絵は、ほかの場面では使わない。
// どの絵も、始まってからの秒数だけで決まる。光は強く点滅させない。動きを減らす設定では、still のところの絵を止めて見せる。
import { isRed, kindOf } from './tiles.ts';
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
const ease = ({ t, life }: Stage) => Math.min(1, t * 6, (life - t) * 4);
/** 牌から、画面のいちばん遠い角まで */
const reach = ({ w, h, x, y }: Stage) => Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
/** 満貫: 金の波紋が、外から牌へ押し寄せて、届くたびに光る */
function ripples(v: Stage) {
  const { pen, t, x, y, n } = v;
  const far = reach(v);
  pen.globalCompositeOperation = 'lighter';
  for (const i of range(7)) {
    const q = (t * 0.95 + i / 7) % 1;
    const r = mix(far, n * 0.7, q ** 0.7);
    for (const [fat, color] of [[22, 'rgb(255 140 20 / .3)'], [9, '#ffc93b'], [3, '#fffbe0']] as const) { pen.globalAlpha = ease(v) * Math.min(1, q * 2.5); pen.strokeStyle = color; pen.lineWidth = fat * (1.2 - q * 0.6); pen.beginPath(); pen.arc(x, y, r, 0, TURN); pen.stroke(); }
  }
  // 波に運ばれてくる、金の粒
  for (const i of range(70)) { const q = (dice(i) + t * 1.1) % 1; const a = dice(i + 90) * TURN + q * 0.5; const r = mix(far, n * 0.6, q ** 0.7); pen.globalAlpha = ease(v) * q; disc(pen, x + Math.cos(a) * r, y + Math.sin(a) * r, 2 + 4 * dice(i + 7), '#ffe89a'); }
  glow(pen, x, y, n * 2.6, '255 205 80', ease(v));
}
/** 満貫: 虹色のシャボン玉が、牌に吸い寄せられて、まわりで弾ける */
function bubbles(v: Stage) {
  const { pen, t, x, y, n } = v;
  const far = reach(v);
  pen.globalCompositeOperation = 'lighter';
  glow(pen, x, y, n * 2.6, '190 150 255', ease(v));
  for (const i of range(34)) {
    const q = (dice(i) + t * (0.55 + dice(i + 3) * 0.3)) % 1;
    const a = dice(i + 40) * TURN + Math.sin(t * 2 + i) * 0.1;
    const near = clamp(q / 0.86);
    const r = mix(far * 0.95, n * 1.15, near ** 1.3);
    const [bx, by, size] = [x + Math.cos(a) * r, y + Math.sin(a) * r, n * (0.18 + 0.32 * dice(i + 9))];
    const film = pen.createConicGradient(t + i, bx, by);
    for (const k of range(7)) film.addColorStop(k / 6, `hsl(${k * 60} 100% 66%)`);
    const pop = clamp((q - 0.86) / 0.14);
    pen.strokeStyle = film; pen.fillStyle = film;
    pen.globalAlpha = ease(v) * (1 - pop) * 0.2; pen.beginPath(); pen.arc(bx, by, size * (1 + pop), 0, TURN); pen.fill();
    pen.globalAlpha = ease(v) * (1 - pop); pen.lineWidth = size * 0.14 * (1 - pop) + 1;
    if (pop) for (const k of range(9)) { const b = (k / 9) * TURN; const out1 = size * (1 + pop * 0.8); pen.beginPath(); pen.moveTo(bx + Math.cos(b) * out1, by + Math.sin(b) * out1); pen.lineTo(bx + Math.cos(b) * out1 * 1.3, by + Math.sin(b) * out1 * 1.3); pen.stroke(); }
    else { pen.beginPath(); pen.arc(bx, by, size, 0, TURN); pen.stroke(); oval(pen, bx - size * 0.4, by - size * 0.45, size * 0.2, size * 0.1, '#ffffff', -0.7); }
  }
}
/** 跳満: 牌から天へ光の柱が突き抜けて、虹の輪がそれを駆け上がる */
function pillars(v: Stage) {
  const { pen, h, t, x, y, n } = v;
  const up = out(span(t, 0, 0.25));
  const wide = n * (1.25 + 0.12 * Math.sin(t * 20));
  pen.globalCompositeOperation = 'lighter';
  pen.globalAlpha = ease(v);
  for (const [part, color] of [[2.1, '255 140 20'], [1.3, '255 210 70'], [0.6, '255 255 235']] as const) {
    const shade = pen.createLinearGradient(x - (wide * part) / 2, 0, x + (wide * part) / 2, 0);
    shade.addColorStop(0, `rgb(${color} / 0)`); shade.addColorStop(0.5, `rgb(${color} / .8)`); shade.addColorStop(1, `rgb(${color} / 0)`);
    pen.fillStyle = shade;
    pen.fillRect(x - (wide * part) / 2, y - y * up, wide * part, y * up);
  }
  for (const i of range(8)) { const q = (t * 0.9 + i / 8) % 1; pen.globalAlpha = ease(v) * (1 - q); pen.strokeStyle = `hsl(${i * 45} 100% 65%)`; pen.lineWidth = 9 * (1 - q) + 2; pen.beginPath(); pen.ellipse(x, y - q * y, n * (1 + q * 1.3), n * 0.34 * (1 + q), 0, 0, TURN); pen.stroke(); }
  // 足もとの光が、卓の上を、牌へ向かって走ってくる
  const foot = y + n * 0.75;
  for (const i of range(54)) { const a = (i / 54) * TURN; const q = (dice(i) + t * 1.3) % 1; const [r1, r2] = [mix(h * 0.7, n * 0.6, q), mix(h * 0.7, n * 0.6, clamp(q + 0.24))]; pen.globalAlpha = ease(v) * Math.min(1, q * 2); pen.strokeStyle = `hsl(${i * 14} 100% 68%)`; pen.lineWidth = 7; pen.beginPath(); pen.moveTo(x + Math.cos(a) * r1, foot + Math.sin(a) * r1 * 0.42); pen.lineTo(x + Math.cos(a) * r2, foot + Math.sin(a) * r2 * 0.42); pen.stroke(); }
}
/** 跳満: 画面の四隅から虹の帯が飛んできて、牌のまわりに巻きつく */
function curtain(v: Stage) {
  const { pen, w, h, t, x, y, n } = v;
  pen.globalCompositeOperation = 'lighter';
  glow(pen, x, y, n * 2.8, '255 190 120', ease(v));
  pen.lineCap = 'round';
  for (const [k, [cx, cy]] of ([[0, 0], [w, 0], [w, h], [0, h]] as const).entries()) {
    const start = Math.atan2(cy - y, cx - x);
    const far = Math.hypot(cx - x, cy - y) + 30;
    const grow = out(span(t, k * 0.05, 0.6 + k * 0.05));
    for (const lane of range(6)) {
      pen.strokeStyle = `hsl(${lane * 56 + t * 60} 100% 60%)`;
      pen.globalAlpha = ease(v) * 0.85;
      pen.lineWidth = n * 0.075;
      pen.beginPath();
      for (const i of range(Math.ceil(70 * grow) + 1)) {
        // はじめはまっすぐ、牌の近くでは、ぐるりと巻く
        const q = i / 70;
        const r = mix(far, n * (0.95 + lane * 0.08), clamp(q / 0.62) ** 0.8) + lane * n * 0.07 * (1 - q);
        const a = start + 3.6 * q ** 2.4 + Math.sin(q * 9 - t * 6) * 0.06 * (1 - q) + lane * 0.02 + t * 0.9 * q ** 3;
        pen.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      pen.stroke();
    }
  }
}
/** 倍満: 光の枠が、回りながら、次々に牌へ閉じていく */
function tunnel(v: Stage) {
  const { pen, t, x, y, n } = v;
  const far = reach(v) * 1.3;
  pen.globalCompositeOperation = 'lighter';
  pen.translate(x, y);
  for (const i of range(14)) {
    const q = (t * 0.75 + i / 14) % 1;
    const size = mix(far, n * 0.62, q ** 0.55);
    pen.save();
    pen.rotate((1 - q) ** 2 * 1.9 * (i % 2 ? 1 : -1));
    for (const [fat, light, alpha] of [[16, 50, 0.35], [6, 62, 0.95], [2, 92, 1]] as const) { pen.globalAlpha = ease(v) * alpha * Math.min(1, q * 3); pen.strokeStyle = `hsl(${i * 26 + t * 120} 100% ${light}%)`; pen.lineWidth = fat; pen.strokeRect(-size, -size * 1.375, size * 2, size * 2.75); }
    pen.restore();
  }
  glow(pen, 0, 0, n * 2.6, '150 220 255', ease(v));
}
/** 倍満: 虹の彗星が、渦を巻いて、牌に吸い込まれる */
function whirl(v: Stage) {
  const { pen, t, x, y, n } = v;
  const far = reach(v);
  pen.globalCompositeOperation = 'lighter';
  pen.lineCap = 'round';
  glow(pen, x, y, n * 3, '255 255 255', ease(v) * 0.8);
  const spot = (i: number, q: number) => { const a = dice(i) * TURN + 5 * q ** 1.5 + t * 0.3; const r = mix(far, n * 0.6, q ** 0.75); return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const; };
  for (const i of range(46)) {
    const q = (dice(i + 50) + t * (0.6 + dice(i + 9) * 0.4)) % 1;
    for (const [fat, light, alpha] of [[14, 55, 0.35], [6, 68, 0.95]] as const) {
      pen.strokeStyle = `hsl(${i * 37} 100% ${light}%)`; pen.lineWidth = fat * (1.1 - q * 0.5); pen.globalAlpha = ease(v) * alpha * Math.min(1, q * 4);
      pen.beginPath(); for (const k of range(9)) pen.lineTo(...spot(i, Math.max(0, q - 0.16 * (1 - k / 8)))); pen.stroke();
    }
    disc(pen, ...spot(i, q), 5, '#ffffff');
  }
}
/** 三倍満: 宝石のかけらが、万華鏡のように、牌のまわりで組み合わさる */
function mirrors(v: Stage) {
  const { pen, w, h, t, x, y, n } = v;
  const far = Math.min(w, h) * 0.5;
  pen.globalCompositeOperation = 'lighter';
  glow(pen, x, y, far * 1.3, '160 90 255', ease(v) * 0.7);
  pen.translate(x, y);
  for (const ring of range(4)) {
    const p = over(span(t, ring * 0.1, 0.45 + ring * 0.1));
    if (p <= 0) continue;
    const count = 12;
    // 外から飛んできて、はまる
    const r = mix(far * 2.4, n * 0.95 + (far - n * 0.6) * ((ring + 0.3) / 4), p);
    const long = (far / 4) * 0.72 * (1 + 0.14 * Math.sin(t * 3 + ring));
    for (const i of range(count)) {
      pen.save();
      pen.rotate(((i + (ring % 2) / 2) / count) * TURN + (ring % 2 ? -1 : 1) * t * 0.5);
      pen.translate(r, 0);
      const wide = Math.min(long * 0.62, (r * Math.PI) / count * 0.92);
      const hue = ring * 80 + (i % 2) * 40 + t * 70;
      pen.globalAlpha = ease(v) * 0.9;
      for (const [side, light] of [[-1, 46], [1, 66]] as const) { path(pen, [[-long, 0], [0, wide * side], [long, 0]]); pen.fillStyle = `hsl(${hue} 100% ${light}%)`; pen.fill(); }
      path(pen, [[-long, 0], [0, wide], [long, 0], [0, -wide]]); pen.strokeStyle = '#ffffff'; pen.lineWidth = 2; pen.stroke();
      pen.restore();
    }
  }
}
/** 三倍満: 牌を芯にして、虹色の花が何重にも開く。花びらが、まわりから集まる */
function corolla(v: Stage) {
  const { pen, w, h, t, x, y, n } = v;
  const far = Math.min(w, h) * 0.5;
  for (const i of range(46)) { const q = (dice(i) + t * 0.6) % 1; const a = dice(i + 70) * TURN + q * 1.6; const r = mix(reach(v), far * 0.8, q); pen.globalAlpha = ease(v) * Math.sin(q * Math.PI); oval(pen, x + Math.cos(a) * r, y + Math.sin(a) * r, n * 0.16, n * 0.08, `hsl(${i * 31} 100% 74%)`, a + t * 3); }
  glow(pen, x, y, far * 1.5, '255 120 220', ease(v) * 0.6);
  pen.translate(x, y);
  for (const ring of range(4).reverse()) {
    const p = over(span(t, ring * 0.12, 0.5 + ring * 0.12));
    if (p <= 0) continue;
    const long = mix(n * 0.8, far, (ring + 1) / 4) * p * (1 + 0.04 * Math.sin(t * 5 + ring));
    const count = 10 + ring * 2;
    pen.globalAlpha = ease(v) * 0.94;
    for (const i of range(count)) {
      pen.save();
      pen.rotate((i / count) * TURN + (ring % 2 ? 1 : -1) * t * 0.25);
      const shade = pen.createLinearGradient(0, 0, long, 0);
      const hue = ring * 72 + t * 60;
      shade.addColorStop(0, `hsl(${hue + 40} 100% 40%)`); shade.addColorStop(0.7, `hsl(${hue} 100% 62%)`); shade.addColorStop(1, `hsl(${hue - 20} 100% 88%)`);
      pen.fillStyle = shade;
      const wide = long * 0.95 * Math.sin(Math.PI / count);
      pen.beginPath(); pen.moveTo(0, 0); pen.quadraticCurveTo(long * 0.6, -wide * 1.7, long, 0); pen.quadraticCurveTo(long * 0.6, wide * 1.7, 0, 0); pen.fill();
      pen.restore();
    }
  }
}
/** 役満: 画面のふちぜんぶから、虹の光線が牌を照らして、大きな虹の輪が回る */
function wheel(v: Stage) {
  const { pen, t, x, y, n } = v;
  const far = reach(v) * 1.1;
  pen.globalCompositeOperation = 'lighter';
  pen.translate(x, y);
  // ふちが濃くて、牌に近づくほど細く、透ける
  for (const i of range(36)) {
    const a = (i / 36) * TURN + t * 0.22;
    const shade = pen.createRadialGradient(0, 0, n * 0.6, 0, 0, far);
    shade.addColorStop(0, `hsl(${i * 30 + t * 90} 100% 75% / .1)`); shade.addColorStop(1, `hsl(${i * 30 + t * 90} 100% 55% / .8)`);
    pen.globalAlpha = ease(v) * (i % 2 ? 0.95 : 0.4);
    pen.fillStyle = shade;
    path(pen, [[Math.cos(a) * n * 0.5, Math.sin(a) * n * 0.5], [Math.cos(a - 0.05) * far, Math.sin(a - 0.05) * far], [Math.cos(a + 0.05) * far, Math.sin(a + 0.05) * far]]);
    pen.fill();
  }
  for (const [k, size] of [1.25, 1.75, 2.3].entries()) {
    const r = n * size * over(span(t, k * 0.12, 0.4 + k * 0.12));
    if (r <= 0) continue;
    const sweep = pen.createConicGradient(t * (k % 2 ? -3 : 3), 0, 0);
    for (const i of range(13)) sweep.addColorStop(i / 12, `hsl(${i * 30} 100% 60%)`);
    pen.globalAlpha = ease(v); pen.strokeStyle = sweep; pen.lineWidth = n * 0.13; pen.beginPath(); pen.arc(0, 0, r, 0, TURN); pen.stroke();
    for (const i of range(8)) { const a = (i / 8) * TURN + t * (k % 2 ? -1.6 : 1.6); disc(pen, Math.cos(a) * r, Math.sin(a) * r, n * 0.09, '#ffffff'); }
  }
  glow(pen, 0, 0, n * 2.6, '255 255 255', ease(v));
}
/** 役満: 虹の滝が、牌めがけて落ちて、しぶきになって卓へ広がる */
function cascade(v: Stage) {
  const { pen, w, t, x, y, n } = v;
  const p = out(span(t, 0, 0.45));
  pen.globalCompositeOperation = 'lighter';
  const count = 22;
  for (const i of range(count)) {
    const q = (i + 0.5) / count - 0.5;
    const [top, foot] = [x + q * Math.max(w * 0.8, n * 5), x + q * n * 1.5];
    const at = (k: number) => [mix(top, foot, 1 - (1 - k) ** 2.2), (y - n * 0.4) * k] as const;
    for (const [fat, light, alpha] of [[2.2, 50, 0.45], [1, 64, 0.95]] as const) { pen.globalAlpha = ease(v) * alpha; pen.strokeStyle = `hsl(${(i / count) * 320 + t * 40} 100% ${light}%)`; pen.lineWidth = n * 0.11 * fat; pen.beginPath(); for (const k of range(13)) pen.lineTo(...at((k / 12) * p)); pen.stroke(); }
    for (const k of range(3)) { const fall = (dice(i * 3 + k) + t * 1.7) % 1; if (fall > p) continue; pen.globalAlpha = ease(v); disc(pen, ...at(fall), n * 0.035, '#ffffff'); }
  }
  for (const i of range(90)) { const q = (dice(i) + t * (0.8 + dice(i + 2) * 0.6)) % 1; const side = dice(i + 5) * 2 - 1; pen.globalAlpha = ease(v) * (1 - q) * clamp(t * 3 - 1); disc(pen, x + side * n * 5 * q, y + n * 0.5 - Math.sin(q * Math.PI) * n * 2.4 * dice(i + 4) + q * n * 1.6, n * (0.05 + 0.1 * dice(i + 6)), `hsl(${i * 23} 100% 78%)`); }
  glow(pen, x, y, n * 2.6, '255 255 255', ease(v));
}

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

// ---- あがり牌。牌の種類で、起きることが違う。役の名前や高さは、ここでは書かない ----

/** 牌が叩きつけられて、光りだすまで */
const SLAM = 0.3;
/** あがり牌を 1 枚、金のふちを付けて置く。wide は幅 */
function prize({ pen, t, tile }: Stage, x: number, y: number, wide: number, turn = 0, rim = '#ffc21a') {
  const big = 1 + 1.4 * (1 - out(span(t, 0, 0.19)));
  const edge = wide * 0.055;
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.scale(big, big);
  pen.fillStyle = rim;
  pen.beginPath(); pen.roundRect(-wide / 2 - edge, -wide * 0.6875 - edge, wide + edge * 2, wide * 1.375 + edge * 2, edge * 2); pen.fill();
  if (tile) pen.drawImage(tile, -wide / 2, -wide * 0.6875, wide, wide * 1.375);
  pen.restore();
}
const size = ({ w, h }: Stage) => Math.min(h * 0.3, w * 0.42);
/** 消えはじめる前は 1 で、終わりに 0 になる */
const leave = ({ t, life }: Stage) => clamp((life - t) * 6);

/** 中: 力をためて、赤いビームを撃つ。横長の画面では右へ、縦長では上へ */
function beam(v: Stage) {
  const { pen, w, h, t } = v;
  const tall = h > w;
  const [x, y] = tall ? [w / 2, h * 0.74] : [w * 0.2, h * 0.46];
  const fire = 0.62;
  const on = out(span(t, fire, fire + 0.14));
  const wide = size(v) * 0.9;
  pen.globalAlpha = leave(v);
  pen.fillStyle = `rgb(20 0 4 / ${0.7 * span(t, 0, 0.3)})`; pen.fillRect(0, 0, w, h);
  pen.save();
  pen.translate(x, y);
  if (tall) pen.rotate(-Math.PI / 2);
  const far = Math.hypot(w, h);
  // ためる。まわりの光の粒が、牌へ吸い込まれる
  const charge = span(t, SLAM, fire + 0.05);
  if (charge && charge < 1) for (const i of range(46)) { const q = (dice(i) + charge * 1.6) % 1; const a = dice(i + 60) * TURN; const r = wide * 2.6 * (1 - q); disc(pen, Math.cos(a) * r, Math.sin(a) * r, 2 + q * 5, i % 3 ? '#ff5a5a' : '#ffffff'); }
  if (on) {
    const shake = Math.sin(t * 70) * wide * 0.02;
    const fat = wide * (1.15 + 0.1 * Math.sin(t * 31)) * on * (1 - 0.6 * span(t, v.life - 0.35, v.life));
    pen.globalCompositeOperation = 'lighter';
    for (const [part, color] of [[1.9, 'rgb(255 0 30 / .28)'], [1.25, 'rgb(255 20 40 / .55)'], [0.8, 'rgb(255 110 90 / .9)'], [0.42, '#ffffff']] as const) { pen.fillStyle = color; pen.beginPath(); pen.roundRect(0, -fat * part / 2 + shake, far * on, fat * part, fat * part / 2); pen.fill(); }
    // ビームに巻きつく、2 本のらせん
    for (const side of [0, Math.PI]) { pen.strokeStyle = 'rgb(255 190 120 / .9)'; pen.lineWidth = 5; pen.beginPath(); for (const i of range(160)) pen.lineTo((i / 159) * far * on, Math.sin(i * 0.206 - t * 26 + side) * fat * 0.85 + shake); pen.stroke(); }
    for (const i of range(5)) { const q = (t * 2.2 + i / 5) % 1; pen.globalAlpha = leave(v) * (1 - q); pen.strokeStyle = '#ffb0a0'; pen.lineWidth = 7; pen.beginPath(); pen.ellipse(q * far * 0.9, 0, fat * 0.24, fat * (0.7 + q * 0.5), 0, 0, TURN); pen.stroke(); }
    pen.globalAlpha = leave(v);
    glow(pen, 0, 0, wide * 2, '255 90 70', 1);
  }
  pen.restore();
  const kick = on * wide * 0.16 * (1 - span(t, fire + 0.1, fire + 0.5));
  prize(v, x - (tall ? 0 : kick), y + (tall ? kick : 0), wide, 0, '#ff3040');
}
/** 發: 煙を吐いて、牌ごと打ち上がる */
function launch(v: Stage) {
  const { pen, w, h, t } = v;
  const wide = size(v) * 0.85;
  const up = span(t, 0.6, v.life - 0.1);
  const y = mix(h * 0.6, -h * 0.35, up ** 2.4) + (t > SLAM && !up ? Math.sin(t * 60) * 4 : 0);
  pen.globalAlpha = leave(v);
  fill(v, '#03160e', '#0a4a2c', '#0f6b3c');
  for (const i of range(34)) { const q = (dice(i) + t * (0.4 + up * 4) * (0.5 + dice(i + 1))) % 1; pen.fillStyle = 'rgb(200 255 220 / .6)'; pen.fillRect(dice(i + 3) * w, q * h * 1.2 - h * 0.1, 2, 8 + up * 90); }
  const burn = span(t, SLAM, 0.6);
  if (burn) {
    const foot = y + wide * 0.68;
    for (const [part, color] of [[1, '#1fd66a'], [0.66, '#b8ff5a'], [0.32, '#ffffff']] as const) { const long = wide * (1.5 + up * 1.6) * burn * part * (1 + 0.12 * Math.sin(t * 50)); path(pen, [[w / 2 - wide * 0.34 * part, foot], [w / 2, foot + long], [w / 2 + wide * 0.34 * part, foot]]); pen.fillStyle = color; pen.fill(); }
    // 地面に広がる煙
    for (const i of range(40)) { const age = span(t, SLAM + dice(i) * 0.6, SLAM + 0.9 + dice(i) * 0.6); if (!age) continue; const side = i % 2 ? 1 : -1; disc(pen, w / 2 + side * out(age) * w * (0.1 + 0.5 * dice(i + 5)), h * (0.98 - 0.16 * dice(i + 8) * age), wide * (0.14 + 0.32 * age), `rgb(${215 + (i % 3) * 20} 245 ${220 + (i % 3) * 14} / ${0.75 * (1 - age * 0.6)})`); }
  }
  prize(v, w / 2, y, wide, 0, '#2fe07a');
}
/** 白: 牌の白が、外へにじみ出して、卓の色を全部消す */
function blank(v: Stage) {
  const { pen, w, h, t } = v;
  const wide = size(v);
  const p = both(span(t, SLAM, 1));
  pen.globalAlpha = leave(v);
  // ふちが波打ちながら、広がっていく
  for (const [late, color] of [[0, '#c9d6e6'], [0.06, '#e6edf5'], [0.12, '#fbfcfe']] as const) {
    const r = Math.hypot(w, h) * 0.68 * clamp(p * 1.15 - late);
    if (!r) continue;
    pen.fillStyle = color;
    pen.beginPath();
    for (const i of range(73)) { const a = (i / 72) * TURN; const far = r * (1 + 0.07 * Math.sin(a * 7 + t * 4) + 0.05 * Math.sin(a * 11 - t * 3)); pen.lineTo(w / 2 + Math.cos(a) * far, h * 0.44 + Math.sin(a) * far); }
    pen.fill();
  }
  // 真っ白な中に、羽根が舞う
  for (const i of range(18)) { const q = (dice(i) + t * 0.22) % 1; oval(pen, dice(i + 4) * w + Math.sin(t * 2 + i) * 34, q * h, 20, 6, `rgb(150 172 204 / ${0.6 * p})`, Math.sin(t * 2 + i) * 0.9); }
  prize(v, w / 2, h * 0.44, wide, 0, '#9fb4cf');
}
/** 東: 地平線から、日が昇る */
function sunrise(v: Stage) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  const p = out(span(t, 0.15, 1));
  const ground = h * 0.76;
  pen.globalAlpha = leave(v);
  fill(v, '#2b2a6e', '#e0604a', '#ffd27a');
  const y = mix(ground + unit * 0.4, ground - unit * 0.3, p);
  glow(pen, w / 2, y, unit * 1.1, '255 210 110', 0.9);
  disc(pen, w / 2, y, unit * 0.38, '#fff0b0');
  disc(pen, w / 2, y, unit * 0.35, '#ff5a2e');
  for (const i of range(6)) { const x = ((dice(i) + t * 0.03) % 1) * w; oval(pen, x, h * (0.1 + i * 0.07), w * 0.13, h * 0.012, 'rgb(255 225 190 / .6)'); }
  pen.fillStyle = '#251a3e'; pen.fillRect(0, ground, w, h);
  for (const i of range(16)) { const q = i / 16; pen.fillStyle = `rgb(255 170 90 / ${0.8 * p * (1 - q)})`; const wide = unit * (0.3 + 0.16 * Math.sin(t * 5 + i * 2)) * (1 + q); pen.fillRect(w / 2 - wide, ground + 6 + q * (h - ground), wide * 2, 4); }
  prize(v, w / 2, h * 0.44, size(v) * 0.9);
}
/** 南: 左右から炎が立って、牌の後ろで合わさる */
function blaze(v: Stage) {
  const { pen, w, h, t } = v;
  const p = out(span(t, 0.15, 0.9));
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(30 4 0 / .78)'; pen.fillRect(0, 0, w, h);
  for (const [layer, color] of ['#8c1204', '#e0340a', '#ff8a1a', '#ffe070'].entries()) {
    const count = 13;
    pen.fillStyle = color;
    pen.beginPath(); pen.moveTo(0, h);
    for (const i of range(count * 2 + 1)) {
      const x = (i / (count * 2)) * w;
      // 端から立ちはじめて、真ん中がいちばん高くなる
      const near = Math.abs(i / count - 1);
      const tip = i % 2 ? 1 : 0.42;
      const tall = h * (0.95 - near * 0.3) * (1 - layer * 0.22) * tip * clamp(p * 2 - (1 - near)) * (0.85 + 0.2 * Math.sin(t * 9 + i * 2.3 + layer));
      pen.quadraticCurveTo(x - w / count / 3, h - tall * 0.5, x + Math.sin(t * 6 + i + layer) * 9, h - tall);
    }
    pen.lineTo(w, h); pen.fill();
  }
  for (const i of range(40)) { const q = (dice(i) + t * (0.5 + dice(i + 2))) % 1; disc(pen, dice(i + 7) * w + Math.sin(t * 4 + i) * 16, h * (1 - q), 3.5 * (1 - q), '#ffd98a'); }
  prize(v, w / 2, h * 0.42, size(v));
}
/** 西: 夕暮れの風に、もみじが渦を巻く */
function maple(v: Stage) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  pen.globalAlpha = leave(v);
  fill(v, '#5a1a3e', '#c2502a', '#f2a93c');
  for (const i of range(54)) {
    const a = dice(i) * TURN + t * (1.3 + dice(i + 2) * 1.1);
    const far = Math.hypot(w, h) * (0.16 + 0.42 * dice(i + 5)) * (1.5 - 0.5 * out(span(t, 0, 0.9)));
    const long = unit * (0.026 + 0.03 * dice(i + 8));
    pen.save();
    pen.translate(w / 2 + Math.cos(a) * far, h * 0.44 + Math.sin(a) * far * 0.8);
    pen.rotate(t * 3 * (dice(i) - 0.5) + i);
    pen.scale(1, 0.55 + 0.45 * Math.sin(t * 4 + i));
    pen.fillStyle = ['#e02a1a', '#ff6a1f', '#ffc02e', '#a81430'][i % 4]!;
    pen.beginPath();
    for (const k of range(14)) { const b = -Math.PI / 2 + ((k / 13 - 0.5) * TURN * 0.82); const reach = k % 2 ? long * 1.7 * (1 - Math.abs(k / 13 - 0.5) * 0.7) : long * 0.55; pen.lineTo(Math.cos(b) * reach, Math.sin(b) * reach); }
    pen.fill();
    pen.fillRect(-long * 0.05, 0, long * 0.1, long * 1.3);
    pen.restore();
  }
  prize(v, w / 2, h * 0.44, size(v), Math.sin(t * 2.4) * 0.05);
}
/** 北: 吹雪が横なぐりに吹いて、牌が氷に閉じこめられる */
function blizzard(v: Stage) {
  const { pen, w, h, t } = v;
  const wide = size(v) * 0.9;
  const ice = out(span(t, 0.45, 0.9));
  pen.globalAlpha = leave(v);
  fill(v, '#0b1c3c', '#2a5a8c', '#a9cfe8');
  pen.lineCap = 'round';
  for (const i of range(110)) { const q = (dice(i) + t * (0.8 + dice(i + 1) * 1.4)) % 1; const x = w * (1.1 - q * 1.25); const y = (dice(i + 2) * 1.2 + q * 0.18) * h - h * 0.1; const long = 8 + dice(i + 3) * 50; pen.strokeStyle = `rgb(255 255 255 / ${0.3 + 0.6 * dice(i + 4)})`; pen.lineWidth = 1 + dice(i + 5) * 5; pen.beginPath(); pen.moveTo(x, y); pen.lineTo(x + long, y - long * 0.16); pen.stroke(); }
  const [x, y] = [w / 2, h * 0.44];
  prize(v, x, y, wide, 0, '#d6f2ff');
  if (!ice) return;
  const edge = range(12).map((i) => { const a = (i / 12) * TURN + 0.2; const far = wide * (0.98 + 0.28 * dice(i + 3)) * ice; return [x + Math.cos(a) * far * 0.82, y + Math.sin(a) * far * 1.08] as const; });
  path(pen, edge);
  pen.fillStyle = 'rgb(170 225 255 / .42)'; pen.fill();
  pen.strokeStyle = '#f4fdff'; pen.lineWidth = 4; pen.stroke();
  pen.lineWidth = 1.5; pen.strokeStyle = 'rgb(255 255 255 / .75)';
  for (const [i, [ex, ey]] of edge.entries()) if (i % 2) { pen.beginPath(); pen.moveTo(mix(x, ex, 0.5), mix(y, ey, 0.5)); pen.lineTo(ex, ey); pen.stroke(); }
}
/** 一索: 牌の後ろで、孔雀が羽根を広げる */
function peacock(v: Stage) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w * 1.15, h);
  const open = both(span(t, 0.2, 0.9));
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(2 16 24 / .8)'; pen.fillRect(0, 0, w, h);
  pen.save();
  pen.translate(w / 2, h * 0.66);
  for (const row of range(3)) for (const i of range(17)) {
    const a = -Math.PI / 2 + (i / 16 - 0.5) * Math.PI * 1.08 * open + Math.sin(t * 2 + i) * 0.012;
    const far = unit * (0.62 - row * 0.14) * (0.55 + 0.45 * open);
    pen.save();
    pen.rotate(a);
    pen.strokeStyle = '#1f8a5a'; pen.lineWidth = 3; pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(far, 0); pen.stroke();
    for (const [long, color, off] of [[0.075, '#1fae6a', 0], [0.055, '#d9c23a', 0.004], [0.04, '#18a0c8', 0.008], [0.022, '#1a1e78', 0.012]] as const) oval(pen, far + unit * off, 0, unit * long, unit * long * 0.62, color);
    pen.restore();
  }
  pen.restore();
  prize(v, w / 2, h * 0.56, size(v) * 0.9, 0, '#25c98a');
}
/** 一筒: 牌の後ろで、大きな歯車がかみ合って回る */
function gears(v: Stage) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  pen.globalAlpha = leave(v);
  fill(v, '#1a1008', '#3a2412', '#1a1008');
  const turn = t * 0.9 * out(span(t, 0.15, 0.7));
  const cog = (x: number, y: number, r: number, teeth: number, way: number, color: string, dark: string) => {
    pen.save();
    pen.translate(x, y);
    pen.rotate(way);
    pen.fillStyle = color;
    pen.beginPath();
    for (const i of range(teeth * 4)) { const a = (i / (teeth * 4)) * TURN; const far = i % 4 < 2 ? r : r * 0.86; pen.lineTo(Math.cos(a) * far, Math.sin(a) * far); }
    pen.fill();
    disc(pen, 0, 0, r * 0.7, dark);
    pen.fillStyle = color;
    for (const i of range(6)) { pen.save(); pen.rotate((i / 6) * TURN); pen.fillRect(-r * 0.06, -r * 0.74, r * 0.12, r * 0.74); pen.restore(); }
    disc(pen, 0, 0, r * 0.24, color);
    disc(pen, 0, 0, r * 0.1, dark);
    pen.restore();
  };
  const r = unit * 0.5;
  for (const [i, [x, y, part]] of ([[-0.98, -0.62, 0.5], [0.98, 0.62, 0.5], [0.95, -0.66, 0.5], [-0.95, 0.66, 0.5]] as const).entries()) cog(w / 2 + x * r * 1.25, h * 0.44 + y * r * 1.25, r * part * 1.2, 12, -turn * 2 + i, '#a8662a', '#2c180a');
  cog(w / 2, h * 0.44, r, 24, turn, '#e8b43c', '#4a2c0e');
  prize(v, w / 2, h * 0.44, size(v) * 0.9);
}
/** 一萬: 大きな太鼓を、2 本のばちで打つ */
function drum(v: Stage) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  const [x, y, r] = [w / 2, h * 0.44, unit * 0.43];
  const beat = ((t - SLAM) / 0.32) % 1;
  const hit = t > SLAM ? Math.max(0, 1 - beat * 3) : 0;
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(20 2 6 / .8)'; pen.fillRect(0, 0, w, h);
  if (t > SLAM) for (const k of range(3)) { const q = (beat + k) / 3; pen.strokeStyle = `rgb(255 200 90 / ${0.7 * (1 - q)})`; pen.lineWidth = 16 * (1 - q) + 1; pen.beginPath(); pen.arc(x, y, r * (1 + q * 1.3), 0, TURN); pen.stroke(); }
  disc(pen, x, y, r * (1 + hit * 0.03), '#8c1a1a');
  for (const i of range(28)) disc(pen, x + Math.cos((i / 28) * TURN) * r * 0.93, y + Math.sin((i / 28) * TURN) * r * 0.93, r * 0.03, '#ffd76a');
  disc(pen, x, y, r * 0.86 * (1 - hit * 0.02), '#f6e6c4');
  prize(v, x, y, size(v) * (0.8 + hit * 0.05));
  for (const side of [-1, 1]) {
    // 右と左が、かわるがわる振り下ろされる
    const mine = Math.floor((t - SLAM) / 0.32) % 2 === (side > 0 ? 0 : 1);
    const lift = t > SLAM && mine ? 1 - hit : 1;
    pen.save();
    pen.translate(x + side * r * (0.55 + 0.45 * lift), y + r * (0.5 - 0.9 * lift));
    pen.rotate(side * (0.9 - 0.5 * lift));
    pen.fillStyle = '#d9a86a'; pen.beginPath(); pen.roundRect(-r * 0.05, 0, r * 0.1, r * 0.95, r * 0.05); pen.fill();
    pen.restore();
  }
}
/** 赤い五: 5 本の赤い光が走って、星の形につながる */
function star(v: Stage) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  const [x, y, r] = [w / 2, h * 0.44, unit * 0.41];
  const tips = range(6).map((i) => { const a = -Math.PI / 2 + i * TURN * 0.4; return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const; });
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(16 0 12 / .8)'; pen.fillRect(0, 0, w, h);
  const full = span(t, 0.95, 1.15);
  if (full) { glow(pen, x, y, r * 1.7, '255 40 70', full); path(pen, tips); pen.fillStyle = `rgb(255 30 60 / ${0.45 * full})`; pen.fill('nonzero'); }
  pen.lineCap = 'round';
  for (const i of range(5)) {
    const p = both(span(t, 0.2 + i * 0.14, 0.36 + i * 0.14));
    if (!p) continue;
    const [[ax, ay], [bx, by]] = [tips[i]!, tips[i + 1]!];
    for (const [fat, color] of [[22, 'rgb(255 20 60 / .4)'], [10, '#ff3a5a'], [4, '#ffffff']] as const) { pen.strokeStyle = color; pen.lineWidth = fat; pen.beginPath(); pen.moveTo(ax, ay); pen.lineTo(mix(ax, bx, p), mix(ay, by, p)); pen.stroke(); }
    if (p < 1) glow(pen, mix(ax, bx, p), mix(ay, by, p), 70, '255 200 200', 1);
  }
  prize(v, x, y, size(v) * 0.66, 0, '#ff2a4a');
}
/** 萬子: 牌の後ろに、数の分だけ、のぼりが立つ。n は牌の数 */
function banners(v: Stage) {
  const { pen, w, h, t, n } = v;
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(20 4 12 / .72)'; pen.fillRect(0, 0, w, h);
  const step = Math.min(w / (n + 0.6), h * 0.2);
  for (const i of range(n)) {
    const p = out(span(t, 0.18 + i * 0.05, 0.5 + i * 0.05));
    if (!p) continue;
    const [x, wide, tall] = [w / 2 + (i - (n - 1) / 2) * step, step * 0.62, h * 0.72];
    const top = mix(h * 1.05, h * (0.1 + 0.035 * Math.abs(i - (n - 1) / 2)), p);
    pen.fillStyle = '#2a1a10'; pen.fillRect(x - wide * 0.56, top - 14, 6, h * 1.2);
    pen.fillStyle = i % 2 ? '#f6ecd4' : '#c8142e';
    const wave = (q: number) => Math.sin(t * 7 + q * 5 + i) * wide * 0.13 * q;
    pen.beginPath(); pen.moveTo(x - wide / 2, top);
    for (const k of range(9)) pen.lineTo(x + wide / 2 + wave(k / 8), top + (k / 8) * tall);
    for (const k of range(9)) pen.lineTo(x - wide / 2, top + (1 - k / 8) * tall);
    pen.fill();
    for (const k of [0.16, 0.84]) { pen.fillStyle = i % 2 ? '#c8142e' : '#ffd76a'; pen.fillRect(x - wide / 2, top + tall * k, wide + wave(k), h * 0.02); }
  }
  prize(v, w / 2, h * 0.48, size(v) * 0.95, 0, '#ffd23a');
}
/** 筒子: 数の分だけの輪が、牌のまわりを回って、外へ飛んでいく */
function wheels(v: Stage) {
  const { pen, w, h, t, n } = v;
  const unit = Math.min(w, h);
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(4 10 34 / .76)'; pen.fillRect(0, 0, w, h);
  const fly = span(t, 0.95, v.life) ** 2;
  for (const i of range(n)) {
    const p = over(span(t, 0.15 + i * 0.03, 0.45 + i * 0.03));
    if (p <= 0) continue;
    const a = (i / n) * TURN + t * 3.4;
    const far = unit * 0.38 * p + Math.hypot(w, h) * 0.7 * fly;
    const r = Math.min(unit * 0.12, (unit * 1.1) / n) * p;
    const [x, y] = [w / 2 + Math.cos(a) * far, h * 0.44 + Math.sin(a) * far];
    for (const [k, color] of ['#f4f8ff', ['#1f6fe0', '#1fa85a', '#e02a3a'][i % 3]!, '#f4f8ff', ['#e02a3a', '#1f6fe0', '#1fa85a'][i % 3]!].entries()) disc(pen, x, y, r * (1 - k * 0.24), color);
    pen.strokeStyle = '#0a1430'; pen.lineWidth = 2;
    for (const k of range(8)) { const b = (k / 8) * TURN + t * 6; pen.beginPath(); pen.moveTo(x + Math.cos(b) * r * 0.54, y + Math.sin(b) * r * 0.54); pen.lineTo(x + Math.cos(b) * r * 0.74, y + Math.sin(b) * r * 0.74); pen.stroke(); }
  }
  prize(v, w / 2, h * 0.44, size(v) * 0.85, 0, '#8ac4ff');
}
/** 索子: 数の分だけの竹が、地面を突き破って伸びる */
function shoots(v: Stage) {
  const { pen, w, h, t, n } = v;
  pen.globalAlpha = leave(v);
  pen.fillStyle = 'rgb(2 20 10 / .76)'; pen.fillRect(0, 0, w, h);
  const step = Math.min(w / (n + 0.4), h * 0.17);
  for (const i of range(n)) {
    const order = Math.abs(i - (n - 1) / 2);
    const p = out(span(t, 0.2 + order * 0.06, 0.55 + order * 0.06));
    if (!p) continue;
    const [x, wide] = [w / 2 + (i - (n - 1) / 2) * step, step * 0.36];
    const top = h * (1 - (0.92 - order * 0.07) * p);
    const shade = pen.createLinearGradient(x - wide / 2, 0, x + wide / 2, 0);
    shade.addColorStop(0, '#0f6a32'); shade.addColorStop(0.4, '#8ae06a'); shade.addColorStop(1, '#0c5228');
    pen.fillStyle = shade;
    // 先は斜めに切れている
    path(pen, [[x - wide / 2, h], [x - wide / 2, top + wide * 1.5], [x + wide / 2, top], [x + wide / 2, h]]); pen.fill();
    pen.fillStyle = '#eaffc4'; path(pen, [[x - wide / 2, top + wide * 1.5], [x + wide / 2, top], [x + wide / 2, top + wide * 0.34], [x - wide / 2, top + wide * 1.84]]); pen.fill();
    for (let y = top + wide * 3; y < h; y += h * 0.13) { pen.fillStyle = '#d6f5a0'; pen.fillRect(x - wide * 0.58, y, wide * 1.16, 5); }
    for (const k of range(7)) { const age = span(t, 0.2 + order * 0.06, 0.9 + order * 0.06); if (age < 1) disc(pen, x + (dice(i * 9 + k) - 0.5) * step * 2 * age, h - Math.sin(age * Math.PI) * h * 0.24 * dice(i + k * 3), 7 * (1 - age), '#8a6a3c'); }
  }
  prize(v, w / 2, h * 0.44, size(v) * 0.95, 0, '#7be05a');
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
  挟み撃ち: { still: 0.44, draw: clash }, 三つ巴: { still: 0.55, draw: trinity },
  東: { still: 0.7, draw: sunrise }, 南: { still: 0.7, draw: blaze }, 西: { still: 0.6, draw: maple }, 北: { still: 0.8, draw: blizzard }, 白: { still: 0.6, draw: blank }, 發: { still: 0.4, draw: launch }, 中: { still: 0.6, draw: beam },
  一萬: { still: 0.7, draw: drum }, 一筒: { still: 0.7, draw: gears }, 一索: { still: 0.75, draw: peacock }, 赤五: { still: 0.8, draw: star }, 萬子: { still: 0.6, draw: banners }, 筒子: { still: 0.5, draw: wheels }, 索子: { still: 0.7, draw: shoots },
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
/** あがった瞬間に、あがり牌へ光を集める絵。満貫から役満まで、段ごとに違う。字は書かない */
export const GLOWS: Readonly<Record<number, readonly SceneName[]>> = { 2: ['波紋', 'シャボン玉'], 3: ['光の柱', '虹の幕'], 4: ['虹の穴', '虹の渦'], 5: ['万華鏡', '虹の花'], 6: ['虹の輪', '虹の滝'] };
/** 前と同じものは選ばない */
export const pick = (from: readonly SceneName[], last: SceneName | undefined, random = Math.random): SceneName => { const rest = from.filter((name) => name !== last); return rest[Math.floor(random() * rest.length)]!; };

/** あがり牌の演出。字牌と、一萬、一筒、一索、赤い五は 1 枚ずつ違う。ほかは、牌の数だけ、のぼり、輪、竹が出る */
export const prizeOf = (tile: number): { scene: SceneName; n: number } => {
  const kind = kindOf(tile);
  if (kind > 26) return { scene: (['東', '南', '西', '北', '白', '發', '中'] as const)[kind - 27]!, n: 1 };
  const [suit, n] = [Math.floor(kind / 9), (kind % 9) + 1];
  if (isRed(tile)) return { scene: '赤五', n };
  return { scene: (n > 1 ? ['萬子', '筒子', '索子'] as const : ['一萬', '一筒', '一索'] as const)[suit]!, n };
};

/** 役の出し方 */
export const styleOf = (yaku: string, han: number): SceneName => yaku.includes('ドラ') ? '宝石' : yaku.endsWith('一色') ? '刷毛' : han > 1 ? '巻物' : '短冊';
