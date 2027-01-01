// 落ちてくるスロップの絵。どれも、ねばねばの玉の中に、AI がよく出すものが 1 つ入っている。
import { KINDS } from './rules.ts';

type Pen = CanvasRenderingContext2D;
const FONT = '"BIZ UDPGothic", "Hiragino Sans", "Yu Gothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
const INK = '#1b2230';
const PAPER = '#fffdf6';

const fill = (to: Pen, d: string, color: string | CanvasGradient) => { to.fillStyle = color; to.fill(new Path2D(d)); };
const line = (to: Pen, d: string, width: number, color = INK) => { to.strokeStyle = color; to.lineWidth = width; to.lineCap = to.lineJoin = 'round'; to.stroke(new Path2D(d)); };
const box = (to: Pen, x: number, y: number, w: number, h: number, color: string | CanvasGradient, r = 4) => { to.fillStyle = color; to.beginPath(); to.roundRect(x, y, w, h, r); to.fill(); };
const dot = (to: Pen, x: number, y: number, r: number, color: string) => { to.fillStyle = color; to.beginPath(); to.arc(x, y, r, 0, Math.PI * 2); to.fill(); };
const word = (to: Pen, text: string, x: number, y: number, size: number, color = INK) => { to.fillStyle = color; to.font = `800 ${size}px ${FONT}`; to.textAlign = 'center'; to.textBaseline = 'middle'; to.fillText(text, x, y); };
/** AI の印の、きらきら */
const spark = (to: Pen, x: number, y: number, r: number, color = PAPER) => { const c = r * 0.16; fill(to, `M${x} ${y - r}Q${x + c} ${y - c} ${x + r} ${y}Q${x + c} ${y + c} ${x} ${y + r}Q${x - c} ${y + c} ${x - r} ${y}Q${x - c} ${y - c} ${x} ${y - r}z`, color); };
const check = (to: Pen, x: number, y: number, s: number) => { box(to, x - s, y - s, s * 2, s * 2, '#22a652', s * 0.35); line(to, `M${x - s * 0.5} ${y}l${s * 0.38} ${s * 0.42}l${s * 0.65} ${-s * 0.85}`, s * 0.3, PAPER); };
const rocket = (to: Pen, x: number, y: number, s: number) => {
  to.save(); to.translate(x, y); to.rotate(Math.PI / 4); to.scale(s, s);
  fill(to, 'M-.45 .5L0 1.4L.45 .5z', '#ff9d1f'); fill(to, 'M-.4 0L-.85 .75L.85 .75L.4 0z', '#d9363e'); fill(to, 'M0 -1.2C.65 -.6 .6 .2 .4 .7H-.4C-.6 .2 -.65 -.6 0 -1.2z', '#e9eef2'); dot(to, 0, -0.25, 0.24, '#1f7fd1');
  to.restore();
};
const bulb = (to: Pen, x: number, y: number, s: number) => { dot(to, x, y - s * 0.25, s * 0.75, '#ffc21a'); box(to, x - s * 0.35, y + s * 0.4, s * 0.7, s * 0.55, '#56708a', s * 0.15); };

/** 中身。玉の半径を 100 として描く。番号は KINDS と同じ */
const INSIDE: ((to: Pen) => void)[] = [
  (to) => { spark(to, -8, 8, 70); spark(to, 44, -42, 30); },
  (to) => { check(to, 0, 0, 52); },
  (to) => { fill(to, 'M-62 -50H62Q78 -50 78 -34V22Q78 38 62 38H2L-30 68L-26 38H-62Q-78 38 -78 22V-34Q-78 -50 -62 -50z', PAPER); word(to, 'たぶん', 0, -4, 46); },
  (to) => { box(to, -58, -66, 116, 132, PAPER, 8); rocket(to, -34, -38, 15); check(to, -34, 1, 13); bulb(to, -34, 41, 16); line(to, 'M-8 -38H44M-8 1H44M-8 41H28', 9); },
  (to) => {
    // 指は 6 本
    const skin = '#ffd0a6';
    for (const color of ['#a85f38', skin]) line(to, 'M-26 14L-50 -32M-14 4L-28 -60M0 0L-4 -70M14 2L20 -62M26 12L44 -42M28 34L66 4', color === skin ? 17 : 24, color);
    fill(to, 'M-38 8Q0 -18 40 10Q44 48 24 76H-22Q-44 46 -38 8z', skin);
    line(to, 'M-38 10Q-44 46 -22 76H24Q36 58 38 42', 4, '#a85f38');
    line(to, 'M-20 38Q0 24 22 34M-16 54Q0 46 14 52', 4, '#d99468');
  },
  (to) => {
    box(to, -66, -56, 132, 112, PAPER, 8);
    for (const [i, h] of [12, 15, 19, 78].entries()) box(to, -50 + i * 26, 40 - h, 18, h, i === 3 ? '#d9363e' : '#b8c2cc', 2);
    line(to, 'M-54 42H54', 5); line(to, 'M-44 6Q0 4 24 -34', 7, '#d9363e'); fill(to, 'M12 -38L34 -48L32 -24z', '#d9363e');
    word(to, '120%', -24, -32, 25);
  },
  (to) => { for (const [x, y, w, color] of [[0, -4, 124, '#c9d2da'], [0, 6, 96, '#e9eef2'], [0, 16, 68, PAPER]] as const) { box(to, x - w / 2, y - w * 0.53, w, w * 1.06, color, 6); line(to, `M${x - w / 2} ${y - w * 0.53}h${w}v${w * 1.06}h${-w}z`, 3); } word(to, 'まとめ', 0, -53, 17); word(to, 'まとめ', 0, -30, 15); word(to, 'まとめ', 0, -4, 15); line(to, 'M-20 14H20M-20 26H20M-20 38H4', 4); },
  (to) => {
    const purple = to.createLinearGradient(-70, -50, 70, 50); purple.addColorStop(0, '#5b5bf0'); purple.addColorStop(0.55, '#a044e8'); purple.addColorStop(1, '#f062b0');
    box(to, -74, -56, 148, 112, INK, 9); box(to, -70, -40, 140, 92, purple, 5);
    for (const [i, color] of ['#ff5f57', '#febc2e', '#28c840'].entries()) dot(to, -63 + i * 11, -48, 3.6, color);
    line(to, 'M-38 -26H38', 9, PAPER); line(to, 'M-24 -12H24', 4, '#ffffffb0'); box(to, -18, -4, 36, 13, PAPER, 7);
    for (const [i, x] of [-60, -18, 24].entries()) { box(to, x, 16, 36, 30, '#ffffffe0', 5); [rocket, check, bulb][i]!(to, x + 18, 26, 6); line(to, `M${x + 8} 39h20`, 3, '#8b6fc0'); }
  },
  (to) => {
    // 本体より長い付録。巻いても巻いても、下へ出てくる
    fill(to, 'M-46 -58H50V6Q50 30 22 30H-8Q-22 30 -22 42T-8 54H58V76H-14Q-48 76 -48 42V-40z', PAPER); line(to, 'M50 -58V6Q50 30 22 30H-8Q-22 30 -22 42T-8 54H58V76H-14Q-48 76 -48 42V-58', 4);
    box(to, -62, -74, 126, 22, '#d9b777', 11); line(to, 'M-51 -74H53A11 11 0 0 1 53 -52H-51A11 11 0 0 1 -51 -74z', 4);
    word(to, '付録', 0, -34, 26); line(to, 'M-32 -12H34M-32 1H34M-32 14H22', 5); line(to, 'M-6 65H46', 4);
  },
  (to) => {
    // 全部混ざったもの。目が合う
    to.save(); to.translate(-50, -42); to.rotate(-0.4); to.scale(0.3, 0.3); INSIDE[7]!(to); to.restore();
    to.save(); to.translate(54, -38); to.rotate(0.35); to.scale(0.36, 0.36); INSIDE[4]!(to); to.restore();
    to.save(); to.translate(-54, 46); to.rotate(0.3); to.scale(0.34, 0.34); INSIDE[3]!(to); to.restore();
    to.save(); to.translate(50, 50); to.rotate(-0.3); to.scale(0.32, 0.32); INSIDE[5]!(to); to.restore();
    spark(to, 0, -72, 18, '#ffe27a'); check(to, 2, 74, 9);
    for (const x of [-22, 24]) { dot(to, x, -6, 21, PAPER); dot(to, x + (x < 0 ? 6 : -4), x < 0 ? -2 : -11, 9, INK); }
    line(to, 'M-28 28Q-12 44 2 32T32 30', 7);
  },
];

/** ねばねばの玉。ふちが波打って、つやがある。当たる大きさ（半径 100）から、はみ出さない */
function goo(to: Pen, kind: number) {
  const { color } = KINDS[kind]!;
  const bumps = 6 + (kind % 4);
  to.beginPath();
  for (let i = 0; i <= 120; i++) { const turn = (i / 120) * Math.PI * 2; const r = 96 + 3 * Math.sin(turn * bumps + kind); to.lineTo(Math.cos(turn) * r, Math.sin(turn) * r); }
  to.closePath();
  to.fillStyle = color; to.fill();
  to.save(); to.clip();
  // 下にたまった、濃いところ。上から垂れてくる
  to.fillStyle = '#00000026';
  to.fill(new Path2D('M-100 30Q-84 62 -66 40T-30 62T4 52T40 70T72 42T100 34V100H-100z'));
  to.restore();
  line(to, 'M-76 -34Q-62 -66 -32 -79', 9, '#ffffffb8'); dot(to, -14, -84, 5, '#ffffffb8');
}

/** いちばん大きく見えるときに合わせて 1 回だけ描き、あとは写す */
const sprites = new Map<number, HTMLCanvasElement>();
export function stamp(to: Pen, kind: number, x: number, y: number, radius: number, angle = 0) {
  let sprite = sprites.get(kind);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = Math.ceil(Math.max(180, KINDS[kind]!.radius * 2 * 3));
    const pen = sprite.getContext('2d')!;
    pen.scale(sprite.width / 200, sprite.width / 200);
    pen.translate(100, 100);
    goo(pen, kind);
    INSIDE[kind]!(pen);
    sprites.set(kind, sprite);
  }
  to.save();
  to.translate(x, y);
  to.rotate(angle);
  to.imageSmoothingQuality = 'high';
  to.drawImage(sprite, -radius, -radius, radius * 2, radius * 2);
  to.restore();
}
