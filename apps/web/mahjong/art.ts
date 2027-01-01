// 牌の絵。全部その場で描くので、画像は読み込まない。
import { isHonor, isRed, kindOf, numberOf, suitOf } from './tiles.ts';

export const COLUMNS = 8;
export const ROWS = 5;
const WIDE = 192;
const TALL = 264;
const IVORY = '#fbf6e9';
const BLUE = '#17388f';
const GREEN = '#0f7a3c';
const RED = '#c9201a';
const INK = '#1a1d2b';
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "YuMincho", "Noto Serif JP", "Noto Serif CJK JP", serif';

/** 0 から 33 が種類、34 から 36 が赤い 5 */
export const cellOf = (tile: number) => isRed(tile) ? 34 + suitOf(kindOf(tile)) : kindOf(tile);

type Pen = CanvasRenderingContext2D;
const circle = (pen: Pen, x: number, y: number, r: number, color: string) => { pen.fillStyle = color; pen.beginPath(); pen.arc(x, y, r, 0, Math.PI * 2); pen.fill(); };
function text(pen: Pen, letter: string, x: number, y: number, size: number, color: string) {
  pen.fillStyle = color;
  pen.font = `900 ${size}px ${SERIF}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(letter, x, y);
}

function dot(pen: Pen, x: number, y: number, r: number, color: string) {
  circle(pen, x, y, r, color);
  circle(pen, x, y, r * 0.72, IVORY);
  circle(pen, x, y, r * 0.5, color);
  circle(pen, x, y, r * 0.18, IVORY);
}
/** 位置は、左右が -1 から 1、上下が -1 から 1 */
const DOTS: [number, number, string][][] = [
  [],
  [[0, -0.6, GREEN], [0, 0.6, BLUE]],
  [[-0.62, -0.7, BLUE], [0, 0, RED], [0.62, 0.7, GREEN]],
  [[-0.5, -0.6, BLUE], [0.5, -0.6, GREEN], [-0.5, 0.6, GREEN], [0.5, 0.6, BLUE]],
  [[-0.6, -0.66, BLUE], [0.6, -0.66, GREEN], [0, 0, RED], [-0.6, 0.66, GREEN], [0.6, 0.66, BLUE]],
  [[-0.5, -0.72, GREEN], [0.5, -0.72, GREEN], [-0.5, 0.08, RED], [0.5, 0.08, RED], [-0.5, 0.74, RED], [0.5, 0.74, RED]],
  [[-0.66, -0.84, GREEN], [0, -0.6, GREEN], [0.66, -0.36, GREEN], [-0.5, 0.22, RED], [0.5, 0.22, RED], [-0.5, 0.8, RED], [0.5, 0.8, RED]],
  [-0.84, -0.28, 0.28, 0.84].flatMap((y): [number, number, string][] => [[-0.5, y, BLUE], [0.5, y, BLUE]]),
  [[-0.74, GREEN], [0, RED], [0.74, BLUE]].flatMap(([y, color]): [number, number, string][] => [-0.66, 0, 0.66].map((x) => [x, Number(y), String(color)])),
];

function stick(pen: Pen, x: number, y: number, length: number, color: string, turn = 0) {
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.fillStyle = color;
  const w = 21;
  for (const top of [-length / 2, 2]) { pen.beginPath(); pen.roundRect(-w / 2, top, w, length / 2 - 2, 8); pen.fill(); }
  pen.fillRect(-w / 2 - 3, -4, w + 6, 8);
  pen.fillStyle = IVORY;
  for (const top of [-length / 2 + 9, 10]) { pen.beginPath(); pen.roundRect(-3, top, 6, length / 2 - 20, 3); pen.fill(); }
  pen.restore();
}

/** 一索は鳥 */
function bird(pen: Pen) {
  pen.save();
  pen.translate(WIDE / 2, TALL / 2 + 6);
  for (const [i, turn] of [-0.75, -0.38, 0, 0.38].entries()) {
    pen.save();
    pen.translate(8, 24);
    pen.rotate(turn - 0.25);
    pen.fillStyle = i % 2 ? BLUE : GREEN;
    pen.beginPath();
    pen.ellipse(0, 48, 13, 42, 0, 0, Math.PI * 2);
    pen.fill();
    circle(pen, 0, 72, 8, IVORY);
    circle(pen, 0, 72, 4.5, RED);
    pen.restore();
  }
  pen.fillStyle = GREEN;
  pen.beginPath();
  pen.moveTo(-16, -62);
  pen.bezierCurveTo(-44, -30, -46, 26, 0, 46);
  pen.bezierCurveTo(44, 40, 46, -4, 18, -22);
  pen.bezierCurveTo(8, -34, 12, -48, 8, -66);
  pen.fill();
  pen.fillStyle = RED;
  pen.beginPath();
  pen.ellipse(8, 10, 24, 15, 0.5, 0, Math.PI * 2);
  pen.fill();
  circle(pen, -6, -76, 20, GREEN);
  circle(pen, -11, -80, 6, IVORY);
  circle(pen, -12, -80, 3, INK);
  pen.fillStyle = '#d99114';
  pen.beginPath();
  pen.moveTo(-24, -80);
  pen.lineTo(-46, -70);
  pen.lineTo(-22, -66);
  pen.fill();
  pen.strokeStyle = RED;
  pen.lineWidth = 5;
  pen.lineCap = 'round';
  for (const x of [-10, 0, 10]) { pen.beginPath(); pen.moveTo(x - 2, -94); pen.lineTo(x * 1.6, -110); pen.stroke(); }
  pen.restore();
}

function paint(pen: Pen, cell: number) {
  const red = cell >= 34;
  const kind = red ? (cell - 34) * 9 + 4 : cell;
  const [cx, cy] = [WIDE / 2, TALL / 2];
  pen.fillStyle = IVORY;
  pen.fillRect(0, 0, WIDE, TALL);
  const n = numberOf(kind);
  if (isHonor(kind)) {
    if (kind === 31) { pen.strokeStyle = BLUE; pen.lineWidth = 7; pen.strokeRect(34, 42, WIDE - 68, TALL - 84); pen.lineWidth = 2.5; pen.strokeRect(46, 54, WIDE - 92, TALL - 108); } else text(pen, '東南西北白發中'[kind - 27]!, cx, cy + 6, 158, kind === 33 ? RED : kind === 32 ? GREEN : INK);
  } else if (suitOf(kind) === 0) {
    text(pen, '一二三四伍六七八九'[n - 1]!, cx, 76, 108, red ? RED : INK);
    text(pen, '萬', cx, 184, 112, RED);
  } else if (suitOf(kind) === 1) {
    if (n === 1) {
      circle(pen, cx, cy, 72, GREEN);
      circle(pen, cx, cy, 62, IVORY);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; circle(pen, cx + Math.cos(a) * 47, cy + Math.sin(a) * 47, 9, i % 2 ? BLUE : GREEN); }
      circle(pen, cx, cy, 31, RED);
      circle(pen, cx, cy, 20, IVORY);
      circle(pen, cx, cy, 12, RED);
    } else for (const [x, y, color] of DOTS[n - 1]!) dot(pen, cx + x * 62, cy + y * 94, n > 7 ? 24 : n > 5 ? 26 : n === 2 ? 36 : 30, red ? RED : color);
  } else {
    // 緑一色になる 2、3、4、6、8 は、緑だけで描く
    const put = (x: number, y: number, length: number, color = GREEN, turn = 0) => stick(pen, cx + x, cy + y, length, red ? RED : color, turn);
    if (n === 1) bird(pen);
    else if (n === 2) { put(0, -56, 96); put(0, 56, 96); }
    else if (n === 3) { put(0, -56, 96); put(-38, 56, 96); put(38, 56, 96); }
    else if (n === 4) for (const x of [-38, 38]) { put(x, -56, 96); put(x, 56, 96); }
    else if (n === 5) { for (const x of [-50, 50]) { put(x, -56, 96); put(x, 56, 96); } put(0, 0, 96, RED); }
    else if (n === 6) for (const x of [-50, 0, 50]) { put(x, -56, 96); put(x, 56, 96); }
    else if (n === 7) { put(0, -84, 68, RED); for (const x of [-50, 0, 50]) { put(x, -6, 72); put(x, 76, 72); } }
    else if (n === 8) for (const [y, way] of [[-56, 1], [56, -1]] as const) { put(-62, y, 96); put(62, y, 96); put(-22, y, 92, GREEN, 0.55 * way); put(22, y, 92, GREEN, -0.55 * way); }
    else for (const [x, color] of [[-52, GREEN], [0, RED], [52, GREEN]] as const) for (const y of [-78, 0, 78]) put(x, y, 68, color);
  }
}

/** 37 種類の絵を、1 枚に並べる */
export function atlas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * WIDE;
  canvas.height = ROWS * TALL;
  const pen = canvas.getContext('2d')!;
  for (let cell = 0; cell < COLUMNS * ROWS; cell++) {
    pen.save();
    pen.translate((cell % COLUMNS) * WIDE, Math.floor(cell / COLUMNS) * TALL);
    pen.beginPath();
    pen.rect(0, 0, WIDE, TALL);
    pen.clip();
    if (cell < 37) paint(pen, cell); else { pen.fillStyle = IVORY; pen.fillRect(0, 0, WIDE, TALL); }
    pen.restore();
  }
  return canvas;
}

/** 光るドラ。牌の上を、虹の帯が走る */
export function shiny(tile: HTMLElement): HTMLElement {
  const one = document.createElement('span');
  one.className = 'dora';
  one.append(tile);
  return one;
}

/** 大きく見せるための、厚みのある牌。-1 なら裏 */
export function thick(source: HTMLCanvasElement, kind: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [WIDE, WIDE * 1.5];
  const pen = canvas.getContext('2d')!;
  const side = canvas.height - TALL;
  const slab = (top: number, height: number, color: string) => { pen.fillStyle = color; pen.beginPath(); pen.roundRect(0, top, WIDE, height, 22); pen.fill(); };
  // 下から順に、背の色、胴、面
  slab(side, TALL, kind < 0 ? '#9c6410' : '#c27c12');
  slab(side * 0.55, TALL, kind < 0 ? '#b87512' : '#d9cfb6');
  pen.beginPath(); pen.roundRect(0, 0, WIDE, TALL, 22); pen.clip();
  if (kind < 0) {
    const shade = pen.createLinearGradient(0, 0, WIDE, TALL);
    for (const [stop, color] of [[0, '#f5b544'], [0.5, '#e39a1f'], [1, '#c97f10']] as const) shade.addColorStop(stop, color);
    pen.fillStyle = shade;
    pen.fillRect(0, 0, WIDE, TALL);
  } else pen.drawImage(source, (kind % COLUMNS) * WIDE, Math.floor(kind / COLUMNS) * TALL, WIDE, TALL, 0, 0, WIDE, TALL);
  return canvas;
}

/** 画面の部品として出す、小さい牌 */
export function small(source: HTMLCanvasElement, tile: number, side = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = side ? [TALL / 2, WIDE / 2] : [WIDE / 2, TALL / 2];
  const pen = canvas.getContext('2d')!;
  if (side) { pen.translate(0, WIDE / 2); pen.rotate(-Math.PI / 2); }
  const cell = cellOf(tile);
  pen.drawImage(source, (cell % COLUMNS) * WIDE, Math.floor(cell / COLUMNS) * TALL, WIDE, TALL, 0, 0, WIDE / 2, TALL / 2);
  canvas.className = side ? 'tile side' : 'tile';
  return canvas;
}
