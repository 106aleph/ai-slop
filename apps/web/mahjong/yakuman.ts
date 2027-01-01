// 役満の演出。役ごとに、場所も、動きも、音も違う。使い回すのは、牌の絵と、名前の書き方だけ。
// どの絵も、始まってからの秒数だけで決まる。同じ秒なら、いつも同じ絵になる。
// 光は強く点滅させない。動きを減らす設定では、still 秒の絵を 1 枚だけ見せる。
import type { Win } from './score.ts';
import type { Sound } from './sound.ts';
import { countKinds, kindOf, parse, type Meld, type MeldType } from './tiles.ts';

type Pen = CanvasRenderingContext2D;
/** 1 コマを描くのに要るもの。t は始まってからの秒数 */
export interface View { pen: Pen; w: number; h: number; t: number; /** 厚みのある牌。-1 なら裏 */ tile(kind: number): HTMLCanvasElement; /** あがった手の種類。鳴いた牌も、あがり牌も入れて、並べてある */ hand: readonly number[]; won: number }
export interface Cue { at: number; play(sound: Sound): void; /** 画面を揺らす強さ */ jolt?: number }
export interface Legend { life: number; /** 名前が出る時刻。ここで紙吹雪が散る */ hit: number; still: number; colors: readonly string[]; draw(view: View): void; cues: readonly Cue[] }

export const FONT = '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';
export const TURN = Math.PI * 2;
export const clamp = (t: number) => Math.min(1, Math.max(0, t));
/** a 秒から b 秒までを、0 から 1 にする */
export const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const out = (t: number) => 1 - (1 - clamp(t)) ** 4;
export const both = (t: number) => { const p = clamp(t); return p * p * (3 - 2 * p); };
/** 少し行きすぎてから、戻って止まる */
export const over = (t: number) => { const p = clamp(t) - 1; return 1 + 2.7 * p ** 3 + 1.7 * p ** 2; };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 番号で決まる、0 から 1 のでたらめ */
export const dice = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// ---- 絵の部品 ----

function fill({ pen, w, h }: View, ...colors: string[]) {
  const shade = pen.createLinearGradient(0, 0, 0, h);
  for (const [i, color] of colors.entries()) shade.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, color);
  pen.fillStyle = shade;
  pen.fillRect(-w, -h, w * 3, h * 3);
}
/** ぼんやりした光。color は「255 200 80」のように書く */
export function glow(pen: Pen, x: number, y: number, r: number, color: string, alpha: number) {
  if (alpha <= 0 || r <= 0) return;
  const light = pen.createRadialGradient(x, y, 0, x, y, r);
  for (const [stop, part] of [[0, 1], [0.35, 0.5], [1, 0]] as const) light.addColorStop(stop, `rgb(${color} / ${clamp(alpha) * part})`);
  pen.fillStyle = light;
  pen.fillRect(x - r, y - r, r * 2, r * 2);
}
export function disc(pen: Pen, x: number, y: number, r: number, color: string) { pen.fillStyle = color; pen.beginPath(); pen.arc(x, y, Math.max(0, r), 0, TURN); pen.fill(); }
export function oval(pen: Pen, x: number, y: number, rx: number, ry: number, color: string, turn = 0) { pen.fillStyle = color; pen.beginPath(); pen.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), turn, 0, TURN); pen.fill(); }
/** 牌を 1 枚。x と y は真ん中で、wide は幅。face は 1 で表、-1 で裏、あいだは横を向いている */
function card({ pen, tile }: View, kind: number, x: number, y: number, wide: number, { turn = 0, alpha = 1, face = 1, halo = '', shine = 1 }: { turn?: number; alpha?: number; face?: number; halo?: string; shine?: number } = {}) {
  if (alpha <= 0 || wide <= 0) return;
  const tall = wide * 1.5;
  if (halo) glow(pen, x, y, wide * 1.7, halo, alpha * shine * 0.8);
  pen.save();
  pen.globalAlpha *= clamp(alpha);
  pen.translate(x, y);
  pen.rotate(turn);
  pen.scale(Math.max(0.03, Math.abs(face)), 1);
  pen.drawImage(tile(face < 0 ? -1 : kind), -wide / 2, -tall / 2, wide, tall);
  pen.restore();
}
type Enter = 'slam' | 'fall' | 'rise' | 'bloom' | 'blow' | 'ink';
/** 役の名前。1 文字ずつ、enter の動きで入ってくる */
function name({ pen, w, h, t }: View, text: string, at: number, colors: readonly string[], { y = 0.5, size = 1, edge = '#14040a', rim = '#ffffff', halo = '', enter = 'slam', gap = 0.13 }: { y?: number; size?: number; edge?: string; rim?: string; halo?: string; enter?: Enter; gap?: number } = {}) {
  if (t < at) return;
  const one = Math.min((w * 0.9) / text.length, h * 0.3, 230) * size;
  pen.save();
  pen.font = `900 ${one}px ${FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.lineJoin = 'round';
  const alpha = pen.globalAlpha;
  if (halo) glow(pen, w / 2, h * y, one * text.length * 0.75, halo, 0.75 * span(t, at, at + 0.5));
  for (const [i, letter] of [...text].entries()) {
    const p = span(t, at + i * gap, at + i * gap + (enter === 'slam' ? 0.16 : 0.6));
    if (p <= 0) continue;
    pen.save();
    pen.translate(w / 2 + (i - (text.length - 1) / 2) * one * 1.02, h * y);
    pen.globalAlpha = alpha * clamp(p * 3);
    if (enter === 'slam') { const big = 1 + 2.6 * (1 - p) ** 2; pen.scale(big, big); }
    if (enter === 'fall') pen.translate(0, -h * 0.5 * (1 - out(p)));
    if (enter === 'rise') pen.translate(0, h * 0.4 * (1 - out(p)));
    if (enter === 'bloom') { const big = Math.max(0.01, over(p)); pen.scale(big, big); }
    if (enter === 'blow') { pen.translate(-w * 0.9 * (1 - out(p)), -h * 0.12 * Math.sin(p * Math.PI)); pen.rotate(-4 * (1 - out(p))); }
    if (enter === 'ink') { pen.beginPath(); pen.rect(-one, -one, one * 2, one * 2 * both(p)); pen.clip(); }
    const shade = pen.createLinearGradient(0, -one / 2, 0, one / 2);
    for (const [n, color] of colors.entries()) shade.addColorStop(n / Math.max(1, colors.length - 1), color);
    for (const [line, color] of [[0.22, edge], [0.11, rim], [0.045, edge]] as const) { pen.lineWidth = one * line; pen.strokeStyle = color; pen.strokeText(letter, 0, 0); }
    pen.fillStyle = shade;
    pen.fillText(letter, 0, 0);
    pen.restore();
  }
  pen.restore();
}
/** 手の中で、want 枚以上ある種類 */
const sets = (hand: readonly number[], want: number) => countKinds(hand.map((kind) => kind * 4)).flatMap((n, kind) => n >= want ? [kind] : []);

// ---- 国士無双: 半紙に、墨で円を描く。十三枚が円に集まったところで、半紙ごと斬る ----

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
function kokushi(v: View) {
  const { pen, w, h, t, won } = v;
  const unit = Math.min(w, h);
  const r = unit * 0.37;
  const cut = 5.5;
  fill(v, '#1a0206', '#5c0612', '#1a0206');
  glow(pen, w / 2, h / 2, unit * 0.9, '255 60 40', 0.5 * span(t, cut, cut + 0.5));
  for (const i of range(34)) { const y = ((dice(i) * h * 1.3 + (t - cut) * (60 + dice(i + 50) * 110)) % (h * 1.2)) - h * 0.1; oval(pen, dice(i + 9) * w + Math.sin(t * 1.3 + i) * 26, y, 9, 5, i % 3 ? '#ff9db0' : '#ffd6dd', t * (1 + dice(i)) + i); }
  name(v, '国士無双', cut + 0.5, ['#fff6d8', '#ffc94a', '#e2231a'], { edge: '#1a0206', halo: '255 90 60' });
  // 斬れた半紙は、上と下に分かれて、ずれながら落ちる
  const part = span(t, cut, cut + 1.3);
  if (part >= 1) return;
  const paper = () => {
    fill(v, '#f6efdf', '#efe3c8');
    for (const i of range(70)) { pen.fillStyle = `rgb(120 90 50 / ${0.05 + dice(i) * 0.06})`; pen.fillRect(dice(i + 3) * w, dice(i + 7) * h, 20 + dice(i) * 70, 1.5); }
    // 墨の円。太さが、筆のように変わる
    const drawn = both(span(t, 0.3, 3.9));
    const steps = Math.floor(150 * drawn);
    for (const i of range(steps)) { const a = -Math.PI * 0.62 + (i / 150) * TURN * 0.97; const fat = unit * (0.05 - 0.032 * (i / 150)) * (0.85 + 0.3 * dice(i)); disc(pen, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, fat, 'rgb(22 18 20 / .82)'); }
    for (const [i, kind] of ORPHANS.entries()) {
      const p = span(t, 0.5 + i * 0.27, 0.86 + i * 0.27);
      if (!p) continue;
      const a = -Math.PI / 2 + (i / 13) * TURN;
      const far = mix(Math.hypot(w, h) * 0.7, r, out(p));
      card(v, kind, w / 2 + Math.cos(a) * far, h / 2 + Math.sin(a) * far, unit * 0.115, { turn: (1 - out(p)) * 5 + Math.sin(i * 3) * 0.06 });
    }
    // 十四枚めが、円の真ん中に来る
    const last = span(t, 4.3, 4.6);
    if (last) card(v, won, w / 2, h / 2, unit * 0.26 * (1 + 2 * (1 - out(last))), { alpha: last * 2 });
  };
  if (!part) { paper(); return; }
  const tilt = h * 0.22;
  for (const side of [-1, 1]) {
    pen.save();
    pen.translate(side * -w * 0.1 * out(part * 2), side * h * (0.05 * out(part * 3) + 1.1 * part ** 3));
    pen.rotate(side * 0.1 * part ** 2);
    pen.beginPath();
    pen.moveTo(-w, h / 2 + tilt * 3);
    pen.lineTo(w * 2, h / 2 - tilt * 3);
    pen.lineTo(w * 2, h / 2 + side * h * 3);
    pen.lineTo(-w, h / 2 + side * h * 3);
    pen.clip();
    paper();
    pen.restore();
  }
  // 太刀の跡
  const gone = 1 - span(t, cut, cut + 0.5);
  if (gone > 0) { pen.save(); pen.globalAlpha = gone; pen.fillStyle = '#ffffff'; pen.beginPath(); pen.moveTo(0, h / 2 + tilt); pen.lineTo(w / 2, h / 2 - unit * 0.025 * gone); pen.lineTo(w, h / 2 - tilt); pen.lineTo(w / 2, h / 2 + unit * 0.025 * gone); pen.fill(); pen.restore(); }
}

// ---- 四暗刻: 闇夜に、伏せた牌が 4 組。何かが見ている。1 組ずつ、ひとりでに裏返る ----

const TURNS = [1.3, 2.3, 3.3, 5];
function suanko(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  fill(v, '#05030f', '#120a2b', '#04020a');
  const [mx, my] = [w * 0.78, h * 0.16];
  glow(pen, mx, my, unit * 0.4, '170 140 255', 0.35);
  disc(pen, mx, my, unit * 0.075, '#e9e2ff');
  disc(pen, mx - unit * 0.032, my - unit * 0.012, unit * 0.068, '#0a0619');
  // 闇の中の目。ときどき、まばたきする
  for (const i of range(11)) {
    const [x, y] = [w * (0.06 + 0.88 * dice(i * 3)), h * (0.08 + 0.84 * dice(i * 3 + 1))];
    const open = span(t, 0.8 + i * 0.3, 1.1 + i * 0.3) * (Math.sin(t * 0.9 + i * 2.1) > -0.9 ? 1 : 0.1) * (1 - span(t, 4.9, 5.2));
    const size = unit * (0.011 + dice(i) * 0.012);
    for (const side of [-1, 1]) { oval(pen, x + side * size * 1.7, y, size, size * 0.72 * open, '#c9a2ff', side * 0.35); oval(pen, x + side * size * 1.7, y, size * 0.25, size * 0.6 * open, '#12031f'); }
  }
  const four = sets(hand, 3).slice(0, 4);
  const wide = w > h * 1.15;
  const lift = both(span(t, 5.5, 6.1));
  // 光を先に全部塗る。あとから塗ると、となりの牌に色がかぶる
  for (const part of ['光', '牌']) for (const [i, kind] of four.entries()) {
    const size = (wide ? Math.min(w * 0.066, h * 0.2) : Math.min(w * 0.135, h * 0.1)) * (1 - lift * 0.3);
    const x = wide ? w * (0.14 + 0.24 * i) : w * (i % 2 ? 0.745 : 0.255);
    const y = wide ? mix(h * 0.5, h * 0.18, lift) : mix(h * (i < 2 ? 0.34 : 0.62), h * (i < 2 ? 0.16 : 0.84), lift);
    const at = TURNS[i]!;
    const lit = span(t, at, at + 0.5);
    if (part === '光') { glow(pen, x, y, size * 3.4, i === 3 ? '255 90 200' : '150 80 255', 0.75 * lit); continue; }
    // 紫の炎
    for (const n of range(9)) { const up = (t * 0.9 + dice(n + i * 20)) % 1; oval(pen, x + (dice(n * 5 + i) - 0.5) * size * 3.4, y + size * (0.9 - up * 2.4), size * 0.24 * (1 - up), size * 0.5 * (1 - up), `rgb(${i === 3 ? '255 110 210' : '165 95 255'} / ${0.4 * lit * (1 - up)})`); }
    for (const n of range(3)) {
      const flip = span(t, at + n * 0.1, at + 0.28 + n * 0.1);
      card(v, kind, x + (n - 1) * size * 1.06, y - Math.sin(flip * Math.PI) * size * 0.5, size, { face: -Math.cos(flip * Math.PI), alpha: span(t, 0.3, 0.9) });
    }
  }
  name(v, '四暗刻', 6, ['#ffffff', '#d9b3ff', '#7a2bd6'], { edge: '#0a0217', rim: '#e9d6ff', halo: '150 70 255', enter: 'bloom' });
}

// ---- 大三元: 白、緑、赤の竜が 1 頭ずつ昇って、三枚の牌になる ----

const DRAGONS = [{ kind: 31, color: '#eef4ff', dark: '#8fa6d8', halo: '215 230 255' }, { kind: 32, color: '#2fe07c', dark: '#067a3c', halo: '50 255 140' }, { kind: 33, color: '#ff4a3d', dark: '#9c0b12', halo: '255 80 60' }] as const;
function daisangen(v: View) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  fill(v, '#0b0d1f', '#232447', '#0b0d1f');
  for (const i of range(16)) { const x = ((dice(i) * 1.6 * w + t * (30 + dice(i + 4) * 50)) % (w * 1.5)) - w * 0.25; oval(pen, x, h * (0.05 + 0.95 * dice(i + 30)), unit * 0.34, unit * 0.055, 'rgb(120 130 190 / .13)'); }
  const meet = 5.3;
  const place = (i: number) => w * (0.5 + (i - 1) * Math.min(0.29, (unit * 0.32) / w));
  for (const [i, one] of DRAGONS.entries()) {
    const from = 0.3 + i * 1.3;
    const age = t - from;
    if (age <= 0) continue;
    const fade = 1 - span(t, meet - 0.1, meet + 0.2);
    glow(pen, place(i), h / 2, unit * 0.5, one.halo, 0.45 * span(age, 0, 1));
    if (fade <= 0) continue;
    // 下の外から入り、輪を描きながら昇って、自分の場所へ戻る
    const path = (s: number) => {
      const turn = s * 2.3 + (i * TURN) / 3;
      const wind = unit * mix(0.36, 0.1, span(s, 1.2, meet - from));
      const enter = 1 - both(span(s, 0, 1.3));
      return { x: mix(w / 2, place(i), span(s, 0.8, meet - from)) + Math.cos(turn) * wind * 1.15 + (i - 1) * w * 0.5 * enter, y: h * 0.5 + Math.sin(turn * 1.25) * wind * 0.95 + h * 0.85 * enter };
    };
    pen.save();
    pen.globalAlpha = fade;
    const size = unit * 0.05;
    for (let n = 46; n >= 0; n--) {
      const s = age - n * 0.028;
      if (s < 0) continue;
      const [here, next] = [path(s), path(s + 0.02)];
      const way = Math.atan2(next.y - here.y, next.x - here.x);
      const fat = size * (1 - n / 52) * (n < 4 ? 0.9 : 1.05);
      pen.save();
      pen.translate(here.x, here.y);
      pen.rotate(way);
      // 背びれ、うろこ、腹
      pen.fillStyle = '#ffd24a';
      pen.beginPath(); pen.moveTo(-fat * 0.6, -fat * 0.7); pen.lineTo(-fat * 0.9, -fat * 1.6); pen.lineTo(fat * 0.5, -fat * 0.7); pen.fill();
      disc(pen, 0, 0, fat, n % 2 ? one.dark : one.color);
      oval(pen, 0, fat * 0.45, fat * 0.8, fat * 0.4, 'rgb(255 244 205 / .8)');
      if (n === 12 || n === 28) for (const side of [-0.5, 0.2]) { pen.strokeStyle = one.dark; pen.lineWidth = fat * 0.42; pen.beginPath(); pen.moveTo(side * fat, fat * 0.7); pen.lineTo(side * fat - fat * 0.5, fat * 1.9); pen.lineTo(side * fat + fat * 0.5, fat * 2.2); pen.stroke(); }
      pen.restore();
    }
    const [here, next] = [path(age), path(age + 0.02)];
    const big = size * 1.55;
    pen.save();
    pen.translate(here.x, here.y);
    pen.rotate(Math.atan2(next.y - here.y, next.x - here.x));
    if (next.x < here.x) pen.scale(1, -1);
    pen.lineCap = 'round';
    for (const n of range(5)) { pen.strokeStyle = n % 2 ? '#ffd24a' : one.dark; pen.lineWidth = big * 0.24; pen.beginPath(); pen.moveTo(-big * 0.5, big * (n - 2) * 0.28); pen.quadraticCurveTo(-big * 1.2, big * (n - 2) * 0.5, -big * 1.9, big * ((n - 2) * 0.55 + 0.25 * Math.sin(t * 9 + n))); pen.stroke(); }
    pen.strokeStyle = '#ffe9a6'; pen.lineWidth = big * 0.2;
    pen.beginPath(); pen.moveTo(-big * 0.1, -big * 0.6); pen.quadraticCurveTo(-big * 0.5, -big * 1.3, -big * 1.3, -big * 1.35); pen.stroke();
    oval(pen, 0, 0, big, big * 0.78, one.color);
    oval(pen, big * 0.95, -big * 0.1, big * 0.72, big * 0.36, one.color);
    oval(pen, big * 0.75, big * 0.42, big * 0.66, big * 0.2, one.dark, 0.3);
    disc(pen, big * 1.45, -big * 0.25, big * 0.1, '#1a0508');
    disc(pen, big * 0.35, -big * 0.3, big * 0.24, '#ffffff');
    disc(pen, big * 0.43, -big * 0.28, big * 0.12, '#1a0508');
    pen.strokeStyle = '#ffd24a'; pen.lineWidth = big * 0.1;
    pen.beginPath(); pen.moveTo(big * 1.4, 0); pen.quadraticCurveTo(big * 1.9, big * 0.9, big * 0.9, big * (1.5 + 0.2 * Math.sin(t * 6))); pen.stroke();
    pen.restore();
    pen.restore();
  }
  // 三枚そろう。名前の場所を空けて、上へ動く
  const wide = Math.min(w * 0.27, unit * 0.3, h * 0.24);
  for (const [i, one] of DRAGONS.entries()) {
    const p = span(t, meet + i * 0.16, meet + 0.3 + i * 0.16);
    if (p) card(v, one.kind, place(i), mix(h * 0.5, h * 0.33, both(span(t, 6, 6.4))), wide * (1 + 1.6 * (1 - out(p))), { alpha: p * 3 });
  }
  name(v, '大三元', 6.3, ['#ffffff', '#ffe27a', '#ff8a1f'], { y: 0.72, edge: '#170a2a', halo: '255 190 80', size: 0.9 });
}

// ---- 大四喜: 空から見た台風。東南西北が吹き込んで回り、最後に目が開く ----

const WINDS = [{ kind: 27, x: 1, y: 0 }, { kind: 28, x: 0, y: 1 }, { kind: 29, x: -1, y: 0 }, { kind: 30, x: 0, y: -1 }] as const;
function daisushi(v: View) {
  const { pen, w, h, t } = v;
  const unit = Math.min(w, h);
  const far = Math.hypot(w, h) / 2;
  fill(v, '#123038');
  const spin = t * 0.5 + 2.2 * span(t, 3.8, 6) ** 2 * 2;
  const eye = unit * 0.62 * over(span(t, 5.6, 6.3));
  pen.save();
  pen.translate(w / 2, h / 2);
  pen.lineCap = 'round';
  // 渦。腕は 7 本で、外ほど太い
  for (const arm of range(7)) for (const layer of range(3)) {
    pen.strokeStyle = ['rgb(214 236 238 / .5)', 'rgb(120 170 180 / .5)', 'rgb(40 82 94 / .6)'][layer]!;
    for (const n of range(20)) {
      const a = (arm / 7) * TURN + n * 0.17 + layer * 0.22 - spin;
      const r = unit * 0.1 + far * 1.25 * (n / 20) ** 1.25;
      pen.lineWidth = unit * (0.02 + 0.11 * (n / 20)) * (1 - layer * 0.2);
      pen.beginPath(); pen.arc(0, 0, r, a, a + 0.24); pen.stroke();
    }
  }
  // 飛ばされている牌の裏
  for (const i of range(26)) { const r = unit * 0.3 + far * dice(i); const a = dice(i + 60) * TURN - spin * (1.2 + dice(i)) * (unit / (r + 1)) * 1.3; card(v, -1, Math.cos(a) * r, Math.sin(a) * r, unit * 0.035, { turn: a * 3, face: -Math.max(0.2, Math.abs(Math.cos(t * 3 + i))) }); }
  // 目。中は、晴れた空
  if (eye > 0) {
    const sky = pen.createRadialGradient(0, 0, 0, 0, 0, eye);
    for (const [stop, color] of [[0, '#ffffff'], [0.45, '#9be4ff'], [0.9, '#2b9be0'], [1, '#e8fbff']] as const) sky.addColorStop(stop, color);
    pen.fillStyle = sky;
    pen.beginPath(); pen.arc(0, 0, eye, 0, TURN); pen.fill();
  }
  pen.restore();
  for (const [i, one] of WINDS.entries()) {
    const at = 0.6 + i * 0.95;
    const p = span(t, at, at + 0.45);
    if (!p) continue;
    // 止まるときは、斜めに並んで、真ん中を名前に空ける
    const a = Math.atan2(one.y, one.x) - 4.25 * Math.PI * both(span(t, 4.2, 6));
    const r = mix(far * 1.5, unit * (0.32 + 0.07 * both(span(t, 5.6, 6.2))), out(p));
    card(v, one.kind, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, unit * 0.17, { turn: (1 - out(p)) * 3, halo: '190 240 255' });
    // 入ってくるときの風
    const gust = 1 - span(t, at, at + 0.8);
    if (gust > 0) { pen.save(); pen.globalAlpha = gust; pen.strokeStyle = '#e8fbff'; pen.lineWidth = 3; for (const n of range(12)) { const off = (n - 5.5) * unit * 0.045; const [sx, sy] = [w / 2 + one.x * far * 1.4 + one.y * off, h / 2 + one.y * far * 1.4 + one.x * off]; pen.beginPath(); pen.moveTo(sx, sy); pen.lineTo(sx - one.x * far * (1 + dice(n)), sy - one.y * far * (1 + dice(n))); pen.stroke(); } pen.restore(); }
  }
  name(v, '大四喜', 6.3, ['#ffffff', '#bdf3ff', '#0a7fb8'], { edge: '#04222e', enter: 'slam', size: 0.82 });
}

// ---- 小四喜: 丘の上の風車。3 つは大きく、1 つは小さい。小さいのが回ると、花びらが舞う ----

function shosushi(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  const gust = both(span(t, 4.6, 5.6));
  fill(v, '#4fb7f0', '#aee4fb', '#fdf3d6');
  for (const i of range(6)) { const x = ((dice(i) * w * 1.5 + t * (12 + 90 * gust)) % (w * 1.5)) - w * 0.25; for (const n of range(4)) oval(pen, x + (n - 1.5) * unit * 0.07, h * (0.08 + 0.3 * dice(i + 8)) - (n % 2) * unit * 0.025, unit * 0.075, unit * 0.045, 'rgb(255 255 255 / .85)'); }
  for (const [x, color, y] of [[0.15, '#8ed16a', 0.8], [0.85, '#74c25a', 0.82], [0.5, '#5aae48', 0.88]] as const) oval(pen, w * x, h * (y + 0.32), w * 0.75, h * 0.42, color);
  const four = [27, 28, 29, 30];
  const tiny = sets(hand, 2).find((kind) => four.includes(kind) && hand.filter((one) => one === kind).length === 2) ?? 30;
  const order = [...four.filter((kind) => kind !== tiny), tiny];
  const spots = [[0.2, 0.5], [0.8, 0.46], [0.5, 0.36], [0.5, 0.74]] as const;
  for (const [i, kind] of order.entries()) {
    const at = [0.4, 1.3, 2.2, 3.6][i]!;
    const p = over(span(t, at, at + 0.55));
    if (t < at) continue;
    const r = Math.min(w * 0.17, h * 0.19) * (i === 3 ? 0.52 : 1) * p;
    const x = w * spots[i]![0];
    const floor = h * (i === 3 ? 0.93 : 0.9);
    const y = mix(floor, h * mix(spots[i]![1], i === 3 ? 0.84 : spots[i]![1] - 0.14, gust), p);
    pen.strokeStyle = '#fffaf0'; pen.lineWidth = Math.max(3, r * 0.1);
    pen.beginPath(); pen.moveTo(x, floor + h * 0.1); pen.lineTo(x, y); pen.stroke();
    const turn = (t - at) * 1.6 + 26 * span(t, 4.6, 8.4) ** 1.4 + i;
    const pair = [['#ff5d73', '#ffb3be'], ['#ffc02e', '#ffe59a'], ['#3b8cff', '#a9ccff'], ['#ff7ad0', '#ffd0ee']][i]!;
    for (const n of range(8)) {
      pen.save();
      pen.translate(x, y);
      pen.rotate(turn + (n / 8) * TURN);
      pen.fillStyle = pair[0]!;
      pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(r, 0); pen.quadraticCurveTo(r * 0.95, r * 0.42, r * 0.5, r * 0.5); pen.fill();
      pen.fillStyle = pair[1]!;
      pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(r, 0); pen.quadraticCurveTo(r * 0.6, r * 0.08, r * 0.42, r * 0.3); pen.fill();
      pen.restore();
    }
    card(v, kind, x, y, r * 0.5);
  }
  // 花びら
  for (const i of range(70)) {
    const speed = 0.12 + 0.5 * dice(i);
    const x = ((dice(i + 5) + (t - 3.6) * speed * (0.35 + gust)) % 1.2) * w - w * 0.1;
    const show = span(t, 3.7 + dice(i) * 0.8, 4.4 + dice(i) * 0.8);
    pen.globalAlpha = show;
    oval(pen, x, h * dice(i + 90) + Math.sin(t * 2 + i) * 30, unit * 0.014, unit * 0.008, i % 3 ? '#ff9ccb' : '#ffffff', t * 3 + i);
  }
  pen.globalAlpha = 1;
  name(v, '小四喜', 5.2, ['#ffffff', '#ffd1e8', '#ff4f9a'], { edge: '#7a1550', rim: '#ffffff', enter: 'blow', gap: 0.24, y: 0.62 });
}

// ---- 字一色: 漆の黒に、金の字が降る。やがて止まって、全部が 1 つの色に染まる ----

const HONORS = '東南西北白發中';
function tsuiso(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  const kinds = [...new Set(hand)].filter((kind) => kind >= 27);
  // 時間が、だんだん遅くなって止まる
  const flow = t < 3 ? t : 3 + (1 - Math.exp(-(t - 3) * 2.2)) / 2.2;
  const dye = both(span(t, 4.5, 5.5)) * Math.hypot(w, h) * 0.62;
  const rain = (ground: string, plain: (alpha: number) => string, head: string) => {
    pen.fillStyle = ground;
    pen.fillRect(0, 0, w, h);
    const size = unit * 0.085;
    const columns = Math.ceil(w / (size * 1.25));
    pen.textAlign = 'center'; pen.textBaseline = 'middle';
    for (const c of range(columns)) {
      const near = 0.55 + 0.6 * dice(c + 2);
      pen.font = `900 ${size * near}px ${FONT}`;
      const long = h + size * 14;
      const top = (dice(c) * long + flow * h * (0.35 + near * 0.5)) % long;
      for (const n of range(12)) { const y = top - n * size * near * 1.15; if (y < -size || y > h + size) continue; pen.fillStyle = n ? plain((1 - n / 12) * near) : head; pen.fillText(HONORS[(kinds[(c * 3 + n) % kinds.length] ?? 27) - 27]!, (c + 0.5) * (w / columns), y); }
    }
  };
  rain('#0a0708', (alpha) => `rgb(226 168 52 / ${alpha * 0.8})`, '#fff3c4');
  // 朱が、真ん中から広がって、全部を染める
  if (dye > 0) {
    pen.save();
    pen.beginPath();
    for (const i of range(60)) { const a = (i / 60) * TURN; const r = dye * (1 + 0.07 * Math.sin(a * 7 + 1) + 0.05 * Math.sin(a * 13)); pen.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r); }
    pen.clip();
    rain('#c3161c', (alpha) => `rgb(255 120 96 / ${alpha * 0.5})`, '#ffb09a');
    pen.restore();
  }
  const wide = Math.min((w * 0.94) / kinds.length, h * 0.17) * 0.94;
  for (const [i, kind] of kinds.entries()) { const p = span(t, 3.3 + i * 0.14, 3.65 + i * 0.14); if (p) card(v, kind, w / 2 + (i - (kinds.length - 1) / 2) * wide * 1.06, mix(h * 0.5, h * 0.25, both(span(t, 5, 5.5))), wide * (1 + 1.4 * (1 - out(p))), { alpha: p * 3 }); }
  name(v, '字一色', 5.5, ['#ffffff', '#fff3df', '#ffe2b8'], { y: 0.6, edge: '#3d0206', rim: '#f0c050', enter: 'ink', gap: 0.38 });
}

// ---- 清老頭: 朱塗りの大きな門。3 度たたくと、一と九の扉が開いて、光があふれる ----

const KNOCKS = [0.9, 1.9, 2.9];
function chinroto(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  const open = both(span(t, 3.9, 5.9));
  fill(v, '#fff7d8', '#ffd873', '#e48a1e');
  glow(pen, w / 2, h * 0.45, Math.hypot(w, h) * 0.55, '255 255 240', 1);
  // 門の中。雲の上に、端の牌が並ぶ
  for (const i of range(18)) oval(pen, ((dice(i) * w * 1.3 + t * 14) % (w * 1.3)) - w * 0.15, h * (0.8 + 0.2 * dice(i + 5)), unit * 0.2, unit * 0.07, 'rgb(255 255 255 / .7)');
  const four = [...new Set(hand)];
  const wide = Math.min((w * 0.9) / four.length, h * 0.16) * 0.94;
  for (const [i, kind] of four.entries()) { const p = span(t, 5 + i * 0.1, 5.5 + i * 0.1); card(v, kind, w / 2 + (i - (four.length - 1) / 2) * wide * 1.08, mix(h * 0.5, h * 0.3, out(p)), wide, { alpha: p }); }
  name(v, '清老頭', 6, ['#fff3c0', '#ff9d2e', '#c01810'], { y: 0.6, edge: '#4a0a04', rim: '#fff6da', enter: 'rise', gap: 0.16 });
  if (open >= 1) return;
  const light = 0.16 * KNOCKS.reduce((sum, at) => sum + (t > at ? Math.exp(-(t - at) * 3) : 0), 0);
  for (const side of [-1, 1]) {
    // 扉は、外側のちょうつがいを軸に、奥へ回る。細く、少し低くなる
    const thin = Math.cos(open * Math.PI * 0.5);
    const sink = h * 0.1 * open;
    pen.save();
    pen.translate(side < 0 ? 0 : w, 0);
    pen.scale(-side * thin, 1);
    const door = w / 2;
    pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(door, sink); pen.lineTo(door, h - sink); pen.lineTo(0, h); pen.closePath(); pen.clip();
    const red = pen.createLinearGradient(0, 0, door, 0);
    for (const [stop, color] of [[0, '#4d0a08'], [0.5, '#a51b14'], [1, '#7c120d']] as const) red.addColorStop(stop, color);
    pen.fillStyle = red;
    pen.fillRect(0, 0, door, h);
    pen.fillStyle = 'rgb(40 4 2 / .5)';
    for (const n of range(5)) pen.fillRect((door * n) / 5, 0, 3, h);
    // 金の鋲と、帯
    const gap = unit * 0.085;
    for (const y of [0.12, 0.3, 0.7, 0.88]) {
      pen.fillStyle = '#5c3510'; pen.fillRect(0, h * y - gap * 0.42, door, gap * 0.84);
      for (let x = gap * 0.6; x < door; x += gap) { disc(pen, x, h * y, gap * 0.28, '#8a5614'); disc(pen, x - gap * 0.05, h * y - gap * 0.06, gap * 0.2, '#f4c552'); disc(pen, x - gap * 0.1, h * y - gap * 0.11, gap * 0.07, '#fffbe0'); }
    }
    pen.fillStyle = `rgb(255 190 90 / ${light})`;
    pen.fillRect(0, 0, door, h);
    // 左は一、右は九。鏡に映らないように、向きを戻す
    const size = Math.min(door * 0.27, h * 0.15);
    for (const n of range(3)) {
      const kind = n * 9 + (side < 0 ? 0 : 8);
      pen.save();
      pen.translate(door * (0.2 + n * 0.3), h * 0.5 + (n % 2 ? 1 : -1) * size * 0.28);
      pen.scale(-side, 1);
      card(v, kind, 0, 0, size);
      pen.restore();
    }
    // 取っ手の輪
    pen.strokeStyle = '#f4c552'; pen.lineWidth = unit * 0.014;
    pen.beginPath(); pen.arc(door * 0.9, h * 0.72 + unit * 0.11, unit * 0.045, 0, TURN); pen.stroke();
    pen.restore();
  }
  // すき間からもれる光。たたくたびに、少し太くなる
  const gapLight = unit * 0.006 * KNOCKS.filter((at) => t > at).length * (1 - open);
  if (gapLight > 0) { pen.fillStyle = '#fff6cf'; pen.fillRect(w / 2 - gapLight, 0, gapLight * 2, h); glow(pen, w / 2, h / 2, unit * 0.4, '255 220 130', 0.5); }
}

// ---- 緑一色: 暗い地面から竹がのびて、竹林になる。奥から、光がさす ----

function ryuiso(v: View) {
  const { pen, w, h, t, hand, won } = v;
  const unit = Math.min(w, h);
  const dawn = both(span(t, 3.6, 5.4));
  fill(v, `rgb(${mix(2, 190, dawn)} ${mix(18, 246, dawn)} ${mix(12, 150, dawn)})`, `rgb(${mix(3, 70, dawn)} ${mix(40, 205, dawn)} ${mix(24, 90, dawn)})`, '#02140b');
  const [sx, sy] = [w / 2, h * 0.36];
  glow(pen, sx, sy, Math.hypot(w, h) * 0.6, '240 255 190', 0.8 * dawn);
  pen.save();
  pen.translate(sx, sy);
  for (const i of range(14)) { const a = (i / 14) * TURN + t * 0.06; pen.fillStyle = `rgb(236 255 190 / ${0.17 * dawn})`; pen.beginPath(); pen.moveTo(0, 0); pen.arc(0, 0, Math.hypot(w, h), a, a + 0.16); pen.fill(); }
  pen.restore();
  // 奥から手前へ。手前ほど、太くて濃い。真ん中は、名前のために空ける
  const count = Math.round(clamp(w / 1100) * 16) + 14;
  for (const i of range(count)) {
    const near = i / count;
    const side = dice(i * 7);
    const x = w * (near > 0.45 ? (i % 2 ? 0.76 + side * 0.25 : side * 0.24) : side);
    const grow = out(span(t, 0.3 + dice(i) * 2.4, 2.1 + dice(i) * 2.6));
    if (!grow) continue;
    const fat = unit * mix(0.018, 0.052, near);
    const long = h * 1.15 * grow;
    const joint = fat * 4.6;
    const [light, mid, dark] = near > 0.5 ? ['#b9f28a', '#2f9e4a', '#0c5a2b'] : ['#8fdc8a', '#3fa564', '#1f7547'];
    const sway = (y: number) => x + Math.sin(t * 0.9 + i) * fat * 0.9 * (y / h) ** 2;
    const shade = pen.createLinearGradient(x - fat / 2, 0, x + fat / 2, 0);
    for (const [stop, color] of [[0, dark], [0.35, light], [0.6, mid], [1, dark]] as const) shade.addColorStop(stop, color);
    for (let y = 0; y < long; y += joint) {
      pen.fillStyle = shade;
      const here = sway(y);
      pen.fillRect(here - fat / 2, h - Math.min(long, y + joint) + 2, fat, Math.min(joint, long - y) - 3);
      pen.fillStyle = '#d8f7b0';
      pen.fillRect(here - fat * 0.56, h - y - 3, fat * 1.12, 3);
      if (y > h * 0.35 && Math.floor(y / joint) % 2 === i % 2) for (const n of range(4)) oval(pen, here + (n % 2 ? 1 : -1) * fat * 1.7, h - y - fat * (0.4 + n * 0.5), fat * 1.5, fat * 0.24, n % 2 ? '#4fc467' : '#2b9448', (n % 2 ? -1 : 1) * (0.5 + 0.1 * Math.sin(t * 2 + n + i)));
    }
  }
  for (const i of range(40)) { const y = ((dice(i) + t * (0.07 + 0.08 * dice(i + 3))) % 1.1) * h; pen.globalAlpha = span(t, 2.6, 3.6); oval(pen, w * dice(i + 20) + Math.sin(t * 1.4 + i) * 34, y, unit * 0.021, unit * 0.005, i % 2 ? '#d6ff8f' : '#58d06d', Math.sin(t * 2 + i) * 1.2); }
  pen.globalAlpha = 1;
  const hero = hand.includes(32) ? 32 : won;
  const p = span(t, 4.3, 5.3);
  if (p) card(v, hero, sx, mix(h * 0.75, h * 0.32, out(p)), Math.min(unit * 0.25, h * 0.24), { alpha: p * 2, halo: '240 255 170' });
  name(v, '緑一色', 5.6, ['#f6ffd8', '#8cf06a', '#0d8f3c'], { y: 0.68, edge: '#02200f', rim: '#f4ffe0', enter: 'rise', halo: '120 255 120' });
}

// ---- 九蓮宝燈: 夜の池。蓮が一から九まで順に咲いて、灯りが空へ昇る ----

function churen(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  const shore = h * 0.36;
  fill(v, '#0c0a2c', '#3a1c5c', '#150b33');
  for (const i of range(60)) disc(pen, w * dice(i), shore * dice(i + 70), 0.8 + dice(i + 5) * 1.3, `rgb(255 244 220 / ${0.35 + 0.4 * Math.sin(t * 1.3 + i) ** 2})`);
  const water = pen.createLinearGradient(0, shore, 0, h);
  water.addColorStop(0, '#4a2a72'); water.addColorStop(1, '#0a0a2c');
  pen.fillStyle = water;
  pen.fillRect(0, shore, w, h);
  disc(pen, w / 2, shore * 0.52, unit * 0.085, '#fff2cf');
  glow(pen, w / 2, shore * 0.52, unit * 0.45, '255 226 160', 0.5);
  for (const i of range(26)) { const y = shore + (i / 26) ** 1.4 * (h - shore); pen.fillStyle = `rgb(255 226 170 / ${0.3 * (1 - i / 26)})`; const long = unit * (0.1 + 0.1 * dice(i)) * (1 + 0.3 * Math.sin(t * 2 + i)); pen.fillRect(w / 2 - long / 2 + Math.sin(t + i * 2) * 8, y, long, 2); }
  const base = Math.floor((sets(hand, 3)[0] ?? hand[0] ?? 0) / 9) * 9;
  const rows = w > h * 1.1 ? [4, 5] : [2, 3, 4];
  let n = 0;
  for (const [row, count] of rows.entries()) for (const c of range(count)) {
    const i = n++;
    const at = 0.7 + i * 0.44;
    const near = mix(0.72, 1.05, row / (rows.length - 1));
    const size = Math.min((w / (rows.at(-1)! + 0.6)) * 0.5, h * 0.085) * near;
    const x = w * (0.5 + (c - (count - 1) / 2) * (0.94 / rows.at(-1)!) * near);
    const y = mix(shore + h * 0.13, h * 0.88, row / (rows.length - 1));
    const bloom = over(span(t, at, at + 0.75));
    for (const k of range(2)) { const wave = (t * 0.35 + k / 2 + i * 0.13) % 1; pen.strokeStyle = `rgb(255 210 240 / ${0.3 * (1 - wave) * span(t, at, at + 0.4)})`; pen.lineWidth = 2; pen.beginPath(); pen.ellipse(x, y + size * 0.3, size * (1 + wave * 1.3), size * (0.3 + wave * 0.4), 0, 0, TURN); pen.stroke(); }
    oval(pen, x - size * 0.7, y + size * 0.36, size * 0.85, size * 0.24, '#14532f');
    oval(pen, x + size * 0.75, y + size * 0.42, size * 0.7, size * 0.2, '#1c6b3c');
    glow(pen, x, y - size * 0.2, size * 2.4, '255 170 210', 0.6 * span(t, at, at + 0.5));
    // 花びらは、外の列から順に開く。つぼみのときは、まとまって立っている
    for (const [ring, petals, color, tip] of [[0, 9, '#e0559b', 1.12], [1, 7, '#ff8fc2', 0.95], [2, 5, '#ffd3e6', 0.75]] as const) for (const k of range(petals)) {
      const lean = ((k - (petals - 1) / 2) / petals) * 2.9 * mix(0.12, 1, bloom);
      const long = size * tip * mix(0.75, 1, bloom) * (1 - 0.25 * Math.abs(Math.sin(lean)));
      pen.save();
      pen.translate(x, y + size * 0.3);
      pen.rotate(lean);
      pen.fillStyle = color;
      pen.beginPath(); pen.moveTo(0, 0); pen.quadraticCurveTo(-size * (0.34 - ring * 0.05), -long * 0.6, 0, -long); pen.quadraticCurveTo(size * (0.34 - ring * 0.05), -long * 0.6, 0, 0); pen.fill();
      pen.restore();
    }
    const up = out(span(t, at + 0.3, at + 1));
    if (up) card(v, base + i, x, y - size * (0.2 + 0.9 * up) + Math.sin(t * 1.6 + i) * 3, size * 0.74, { alpha: up, halo: '255 220 150', shine: 0.8 });
  }
  // 灯籠
  for (const i of range(30)) {
    const age = t - 4.9 - dice(i) * 1.8;
    if (age < 0) continue;
    const size = unit * (0.018 + 0.026 * dice(i + 4));
    const [x, y] = [w * dice(i + 40) + Math.sin(age + i) * 18, h * (0.95 - dice(i + 8) * 0.3) - age * h * (0.13 + 0.12 * dice(i + 2))];
    pen.globalAlpha = clamp(age * 2);
    glow(pen, x, y, size * 3.4, '255 170 70', 0.55);
    pen.fillStyle = '#ffcf70';
    pen.beginPath(); pen.moveTo(x - size * 0.7, y - size); pen.lineTo(x + size * 0.7, y - size); pen.lineTo(x + size * 0.5, y + size); pen.lineTo(x - size * 0.5, y + size); pen.fill();
    oval(pen, x, y + size * 0.4, size * 0.26, size * 0.42, '#fff8d8');
  }
  pen.globalAlpha = 1;
  const veil = 0.45 * span(t, 5.9, 6.5);
  pen.fillStyle = `rgb(14 6 40 / ${veil})`;
  pen.fillRect(0, 0, w, h);
  name(v, '九蓮宝燈', 6.3, ['#fff7d6', '#ffc1dd', '#f0489a'], { edge: '#2b0638', rim: '#fff0c0', enter: 'bloom', gap: 0.24, halo: '255 150 210' });
}

// ---- 四槓子: 岩の上に、牌の塔が 4 本落ちてくる。落ちるたびに地面が割れて、最後に噴火する ----

const DROPS = [0.7, 1.7, 2.7, 4.2];
function sukantsu(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  const fire = span(t, 4.9, 5.6);
  const ground = h * 0.74;
  fill(v, '#120608', '#3a0e0a', '#7a1f0a');
  glow(pen, w / 2, ground, Math.hypot(w, h) * 0.6, '255 110 20', 0.25 + 0.6 * fire);
  for (const i of range(14)) oval(pen, ((dice(i) * 1.4 * w + t * 22) % (w * 1.4)) - w * 0.2, h * 0.16 * dice(i + 4), unit * 0.26, unit * 0.09, 'rgb(30 14 16 / .6)');
  // 噴き上がる溶岩
  if (fire) for (const i of range(110)) {
    const age = (t - 4.9 + dice(i) * 1.5) % 1.9;
    if (age > t - 4.9) continue;
    const [vx, vy] = [(dice(i + 1) - 0.5) * w * 0.75, -h * (0.75 + 0.75 * dice(i + 2))];
    const size = unit * (0.008 + 0.02 * dice(i + 3)) * (1 - age / 2.2);
    disc(pen, w / 2 + vx * age, ground + vy * age + h * 0.72 * age * age, size * 1.7, 'rgb(255 80 10 / .35)');
    disc(pen, w / 2 + vx * age, ground + vy * age + h * 0.72 * age * age, size, i % 3 ? '#ffb02e' : '#fff2a6');
  }
  pen.fillStyle = '#1c0f10';
  pen.beginPath(); pen.moveTo(0, ground);
  for (const i of range(25)) pen.lineTo((i / 24) * w, ground + (dice(i + 200) - 0.5) * h * 0.035);
  pen.lineTo(w, h); pen.lineTo(0, h); pen.fill();
  const four = sets(hand, 4).slice(0, 4);
  const wide = Math.min(w * 0.185, h * 0.15);
  // 割れ目。塔が落ちたところから、溶岩が光る
  pen.lineCap = pen.lineJoin = 'round';
  for (const [i] of four.entries()) {
    const at = DROPS[i]! + 0.34;
    const crack = out(span(t, at, at + 0.5));
    if (!crack) continue;
    const x = w * (0.14 + 0.24 * i);
    for (const k of range(5)) {
      const way = Math.PI * (0.12 + 0.19 * k);
      const points = range(7).map((n) => { const r = (n / 6) * unit * 0.34 * crack; return [x + Math.cos(way) * r * 1.3 + (dice(i * 50 + k * 9 + n) - 0.5) * r * 0.3, ground + 6 + Math.sin(way) * r * 0.85] as const; });
      for (const [line, color] of [[11, 'rgb(255 70 0 / .4)'], [5, '#ff8a1c'], [2, '#fff0a0']] as const) { pen.strokeStyle = color; pen.lineWidth = line * (1 + fire * 0.9); pen.beginPath(); for (const [px, py] of points) pen.lineTo(px, py); pen.stroke(); }
    }
  }
  for (const [i, kind] of four.entries()) for (const n of range(4)) {
    const at = DROPS[i]! + n * 0.09;
    const p = span(t, at, at + 0.2);
    if (!p) continue;
    const x = w * (0.14 + 0.24 * i);
    // 下から順に積む
    card(v, kind, x, mix(-h * 0.3, ground - wide * (0.7 + n * 0.78) + h * 0.02, p ** 2), wide, { turn: (dice(i * 4 + n) - 0.5) * 0.05 });
  }
  pen.fillStyle = `rgb(20 4 2 / ${0.45 * span(t, 5.4, 5.8)})`;
  pen.fillRect(0, 0, w, h);
  name(v, '四槓子', 5.6, ['#fff6b0', '#ff9a1a', '#d11a00'], { edge: '#1c0300', rim: '#ffdf70', halo: '255 110 20', gap: 0.2 });
}

// ---- 天和: 重い雲が割れて、光の柱が降りる。十四枚が、天から舞い降りる ----

function tenho(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  const part = both(span(t, 0.9, 3));
  fill(v, '#ffe9a8', '#8fd0ff', '#dff3ff');
  glow(pen, w / 2, 0, Math.hypot(w, h) * 0.9, '255 250 215', 1);
  pen.save();
  pen.translate(w / 2, -h * 0.12);
  for (const i of range(11)) { const a = Math.PI / 2 + (i - 5) * 0.17 + Math.sin(t * 0.4 + i) * 0.025; pen.fillStyle = `rgb(255 252 220 / ${0.2 * part})`; pen.beginPath(); pen.moveTo(0, 0); pen.arc(0, 0, h * 1.5, a - 0.045, a + 0.045); pen.fill(); }
  pen.restore();
  // 左右に分かれていく雲。はじめは、画面をふさいでいる
  for (const layer of range(3)) for (const i of range(26)) {
    const side = i % 2 ? 1 : -1;
    const near = 0.6 + layer * 0.3;
    const x = w / 2 + side * (w * (0.03 + 0.5 * dice(i + layer * 40)) + w * (0.42 + 0.2 * layer) * part * (1 - 0.35 * dice(i + 7)));
    const y = h * dice(i * 3 + layer * 17);
    const r = unit * 0.2 * near;
    for (const k of range(3)) { const day = Math.round(mix(34 + 52 * dice(i * 5 + k + layer), 250, part)); disc(pen, x + (k - 1) * r * 0.8, y - (k === 1 ? r * 0.3 : 0), r * (k === 1 ? 1 : 0.75), `rgb(${day - 18 + layer * 9} ${day - 10 + layer * 5} ${Math.min(255, day + 12)} / ${mix(0.95, 0.75, part)})`); }
  }
  // 十四枚。羽のようにゆれながら降りて、虹のように並ぶ
  const wide = Math.min((w * 0.96) / 14, unit * 0.09) * 1.02;
  for (const [i, kind] of hand.slice(0, 14).entries()) {
    const at = 2 + i * 0.16;
    const p = both(span(t, at, at + 1.7));
    if (!p) continue;
    const lane = (i - 6.5) / 6.5;
    card(v, kind, w / 2 + lane * wide * 6.5 + Math.sin(p * 9 + i) * unit * 0.05 * (1 - p), mix(-h * 0.15, h * (0.24 + 0.07 * lane * lane), p), wide, { turn: Math.sin(p * 8 + i) * 0.5 * (1 - p) + lane * 0.12, halo: '255 240 170', shine: 0.6 });
  }
  for (const i of range(26)) { const y = ((dice(i) + t * (0.05 + 0.05 * dice(i + 3))) % 1.1) * h; const x = w * dice(i + 20) + Math.sin(t * 1.1 + i) * 40; const turn = Math.sin(t * 1.3 + i) * 0.9; pen.globalAlpha = 0.9 * part; oval(pen, x, y, unit * 0.026, unit * 0.008, '#ffffff', turn); pen.strokeStyle = '#d9c48a'; pen.lineWidth = 1; pen.beginPath(); pen.moveTo(x - Math.cos(turn) * unit * 0.03, y - Math.sin(turn) * unit * 0.03); pen.lineTo(x + Math.cos(turn) * unit * 0.02, y + Math.sin(turn) * unit * 0.02); pen.stroke(); }
  pen.globalAlpha = 1;
  // 後光の輪
  const ring = over(span(t, 6, 6.6));
  if (ring > 0) for (const [line, color] of [[18, 'rgb(255 214 90 / .45)'], [7, '#ffd75a'], [2, '#ffffff']] as const) { pen.strokeStyle = color; pen.lineWidth = line; pen.beginPath(); pen.ellipse(w / 2, h * 0.4, unit * 0.26 * ring, unit * 0.055 * ring, 0, 0, TURN); pen.stroke(); }
  name(v, '天和', 5.8, ['#ffffff', '#ffe680', '#e09a00'], { y: 0.6, edge: '#7a4a00', rim: '#ffffff', enter: 'fall', gap: 0.3, halo: '255 255 230' });
}

// ---- 地和: 月の地面から、地球が昇る。十四枚が、輪になって回る ----

function chiho(v: View) {
  const { pen, w, h, t, hand } = v;
  const unit = Math.min(w, h);
  fill(v, '#01020a', '#050a1e', '#0a1430');
  for (const i of range(110)) disc(pen, w * dice(i), h * dice(i + 200), 0.6 + dice(i + 9) * 1.4, `rgb(255 255 255 / ${0.25 + 0.6 * dice(i + 31)})`);
  const r = unit * 0.3;
  const rise = both(span(t, 0.6, 4.2));
  const [x, y] = [w / 2, mix(h + r * 1.1, h * 0.36, rise)];
  const orbit = (front: boolean) => {
    for (const [i, kind] of hand.slice(0, 14).entries()) {
      const p = out(span(t, 3 + i * 0.1, 3.8 + i * 0.1));
      const a = (i / 14) * TURN + t * 0.55;
      if (!p || (Math.sin(a) > 0) !== front) continue;
      const deep = 0.78 + 0.28 * Math.sin(a);
      const wide = Math.min(w * 0.47, r * 1.75) * mix(2, 1, p);
      card(v, kind, x + Math.cos(a) * wide, y + Math.sin(a) * r * 0.5 + Math.cos(a) * r * 0.22, unit * 0.088 * deep, { alpha: p });
    }
  };
  glow(pen, x, y, r * 1.75, '70 170 255', 0.75);
  orbit(false);
  // 地球
  pen.save();
  pen.beginPath(); pen.arc(x, y, r, 0, TURN); pen.clip();
  const sea = pen.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  for (const [stop, color] of [[0, '#63c8ff'], [0.55, '#1668c9'], [1, '#062a6b']] as const) sea.addColorStop(stop, color);
  pen.fillStyle = sea;
  pen.fillRect(x - r, y - r, r * 2, r * 2);
  for (const i of range(13)) {
    // 陸と雲。球の上を回って、ふちでは細くなる
    const a = (i / 13) * TURN + t * 0.22;
    if (Math.cos(a) < -0.1) continue;
    const [lx, ly, thin] = [x + Math.sin(a) * r, y + (((i * 5) % 13) / 12 - 0.5) * r * 1.5, Math.max(0.06, Math.cos(a))];
    for (const k of range(5)) oval(pen, lx + (dice(i * 9 + k) - 0.5) * r * 0.42 * thin, ly + (dice(i * 7 + k) - 0.5) * r * 0.42, r * (0.09 + 0.12 * dice(i + k)) * thin, r * (0.07 + 0.1 * dice(i * 3 + k)), k % 2 ? '#3aa84f' : '#7fb04a', dice(k) * 3);
    oval(pen, lx + r * 0.1, ly - r * 0.16, r * 0.32 * thin, r * 0.035, 'rgb(255 255 255 / .75)', 0.12);
  }
  const night = pen.createLinearGradient(x - r, y - r, x + r, y + r);
  night.addColorStop(0.45, 'rgb(0 4 20 / 0)'); night.addColorStop(1, 'rgb(0 4 20 / .82)');
  pen.fillStyle = night;
  pen.fillRect(x - r, y - r, r * 2, r * 2);
  pen.restore();
  pen.strokeStyle = 'rgb(150 225 255 / .8)'; pen.lineWidth = 2.5; pen.beginPath(); pen.arc(x, y, r, 0, TURN); pen.stroke();
  orbit(true);
  // 月の地面
  const moon = (at: number) => h * 0.84 + Math.sin(at * 5) * h * 0.014 - Math.sin(at * Math.PI) * h * 0.05 + h * 0.08 * both(span(t, 4.6, 5.6));
  const dust = pen.createLinearGradient(0, h * 0.78, 0, h);
  dust.addColorStop(0, '#c9ced8'); dust.addColorStop(1, '#3c4250');
  pen.fillStyle = dust;
  pen.beginPath(); pen.moveTo(0, h); for (const i of range(41)) pen.lineTo((i / 40) * w, moon(i / 40)); pen.lineTo(w, h); pen.fill();
  for (const i of range(12)) { const at = dice(i + 3); const size = unit * (0.02 + 0.05 * dice(i)); const cy = mix(moon(at) + size * 0.7, h, dice(i + 60)); oval(pen, at * w, cy, size, size * 0.3, '#767d8c'); oval(pen, at * w, cy + size * 0.07, size * 0.86, size * 0.22, '#4b5260'); }
  name(v, '地和', 5.6, ['#f2ffff', '#6fe3ff', '#138a5a'], { y: 0.77, edge: '#021a30', rim: '#e8fcff', enter: 'rise', gap: 0.3, halo: '60 190 255' });
}

// ---- 数え役満: 13 段の階段を、あがり牌が 1 翻ずつ跳ねて登る ----

/** 満貫、跳満、倍満、三倍満、数え役満に届くところで、空の色が変わる */
const SKIES = [[0, '#0a1030', '#1b2a6b'], [5, '#06302f', '#0f8a6a'], [6, '#3a2400', '#d07a10'], [8, '#3d0626', '#d22668'], [11, '#250a52', '#8a3cf0'], [13, '#5a2c00', '#ffc63a']] as const;
/** 何段めに、いつ着くか。上ほど、間が空く */
const HOPS = range(13).map((i) => 0.5 + i * 0.3 + (i === 12 ? 0.7 : 0));
function kazoe(v: View) {
  const { pen, w, h, t, won } = v;
  const unit = Math.min(w, h);
  const steps = HOPS.filter((at) => t >= at + 0.24).length;
  const top = HOPS[12]! + 0.24;
  const sky = [...SKIES].reverse().find(([from]) => steps >= from)!;
  fill(v, sky[1], sky[2]);
  const party = span(t, top, top + 0.5);
  if (party) { pen.save(); pen.translate(w / 2, h * 0.42); for (const i of range(18)) { const a = (i / 18) * TURN + t * 0.12; pen.fillStyle = `rgb(255 250 200 / ${0.24 * party})`; pen.beginPath(); pen.moveTo(0, 0); pen.arc(0, 0, Math.hypot(w, h), a, a + 0.15); pen.fill(); } pen.restore(); }
  const tread = (w * 0.94) / 13;
  const climb = Math.min(h * 0.58, tread * 13 * 0.8) / 13;
  const floor = h * 0.94;
  const place = (i: number) => ({ x: w * 0.03 + tread * (i + 0.5), y: floor - climb * (i + 1) });
  pen.textAlign = 'center'; pen.textBaseline = 'middle';
  for (const i of range(13)) {
    const { x, y } = place(i);
    const lit = i < steps;
    const warm = span(t, HOPS[i]! + 0.24, HOPS[i]! + 0.7);
    const hue = 210 - i * 16;
    pen.fillStyle = lit ? `hsl(${hue} 90% ${mix(78, 50, warm)}%)` : 'rgb(255 255 255 / .13)';
    pen.fillRect(x - tread / 2, y, tread - 2, h - y);
    pen.fillStyle = lit ? '#ffffff' : 'rgb(255 255 255 / .35)';
    pen.fillRect(x - tread / 2, y, tread - 2, 4);
    pen.font = `900 ${Math.min(tread * 0.62, 44)}px ${FONT}`;
    pen.fillStyle = lit ? '#14062a' : 'rgb(255 255 255 / .5)';
    pen.fillText(String(i + 1), x, y + Math.min(tread * 0.62, 44) * 0.9);
  }
  // 跳ねる牌。着くまでのあいだは、弧を描く
  const wide = Math.max(tread * 0.95, unit * 0.1);
  const going = HOPS.findLastIndex((at) => t >= at);
  const p = going < 0 ? 0 : span(t, HOPS[going]!, HOPS[going]! + 0.24);
  const before = going > 0 ? place(going - 1) : { x: -wide, y: floor };
  const after = place(Math.max(0, going));
  const squash = going >= 0 && p >= 1 ? Math.exp(-(t - HOPS[going]! - 0.24) * 14) * 0.2 : 0;
  card(v, won, mix(before.x, after.x, p), mix(before.y, after.y, p) - wide * (0.75 - squash) - Math.sin(p * Math.PI) * climb * 1.9, wide * (1 + squash), { turn: Math.sin(p * Math.PI) * 0.35, halo: '255 250 200' });
  // 上に着いたら、花火
  if (party) for (const k of range(5)) {
    const age = (t - top - k * 0.42) % 2.1;
    if (t - top - k * 0.42 < 0) continue;
    const [x, y] = [w * (0.12 + 0.19 * k), h * (0.16 + 0.14 * dice(k + 3))];
    for (const i of range(26)) { const a = (i / 26) * TURN; const far = unit * 0.24 * out(age / 1.1); disc(pen, x + Math.cos(a) * far, y + Math.sin(a) * far + age * age * unit * 0.05, unit * 0.014 * clamp(1.6 - age), `hsl(${(k * 70 + i * 6) % 360} 100% 70%)`); }
  }
  name(v, '数え役満', top + 0.5, ['#fffce0', '#ffd02e', '#ff5a1f'], { y: 0.42, size: 0.86, edge: '#3a0a2a', gap: 0.11, halo: '255 240 150' });
}

// ---- 役と演出の組 ----

/** 名前が出るときの、低い一撃 */
const land = (sound: Sound, notes: readonly number[], power = 1.1) => { sound.impact(power); sound.drop(power * 0.9); sound.crash(1); sound.stab(notes, 1.8, 0.14); sound.kyuin('発表', 1.1, sound.now + 0.06, Math.max(0, notes.at(-1)! % 5), 4); };
const cue = (at: number, play: Cue['play'], jolt = 0): Cue => ({ at, play, jolt });

/** 名前が出たあと、消えるまで鳴らし続ける。gap 秒ごとに、n 番めを鳴らす */
const tail = (hit: number, gap: number, count: number, play: (sound: Sound, n: number) => void): Cue[] => range(count).map((n) => cue(hit + 0.5 + n * gap, (sound) => play(sound, n)));

/** 役満の名前から、その役だけの演出 */
export const LEGENDS: Readonly<Record<string, Legend>> = {
  国士無双: { life: 9.2, hit: 6, still: 8.4, colors: ['#ff9db0', '#ffd6dd', '#e2231a', '#ffc94a'], draw: kokushi, cues: [
    cue(0.3, (s) => s.wind(3.6, 0.5)),
    ...range(13).map((i) => cue(0.78 + i * 0.27, (s) => { s.clack(1.2, Math.sin((i / 13) * TURN) * 0.8); s.taiko(0.45 + i * 0.04, -i % 2 * 3); }, 4)),
    cue(4.55, (s) => { s.clack(1.8); s.gong(0.7); }, 16),
    // 斬る前に、一度だけ、静かになる
    cue(5.5, (s) => s.slash(1.2), 30),
    cue(6, (s) => { land(s, [-24, -12, -5, 0, 3, 7]); for (const i of range(4)) s.taiko(1, 0, s.now + i * 0.13); }, 50),
    ...tail(6, 0.16, 15, (s, n) => { s.taiko(n % 4 ? 0.5 : 1.1, n % 4 ? 3 : 0); if (n % 8 === 0) s.stab([-12, -5, 0, 3 + n / 4], 0.9, 0.11); }),
  ] },
  四暗刻: { life: 9.2, hit: 6, still: 8.4, colors: ['#d9b3ff', '#7a2bd6', '#ff6ed2', '#ffffff'], draw: suanko, cues: [
    ...[0.4, 1, 1.8, 2.8, 3.8, 4.4].map((at) => cue(at, (s) => s.heart(1))),
    ...TURNS.map((at, i) => cue(at, (s) => { s.clack(1.3); s.voices([-21 + i, -14 + i, -9 + i * 2], 1.5, 0.12); s.bell(6 + i * 3, 1.4, 0.12); if (i === 3) s.impact(0.8); }, i === 3 ? 26 : 8)),
    cue(6, (s) => { land(s, [-21, -9, -2, 3, 6]); s.voices([-9, -2, 3, 10], 2.8, 0.18); }, 46),
    ...tail(6, 0.3, 8, (s, n) => { s.heart(0.8); s.bell([18, 15, 10, 6][n % 4]!, 1.1, 0.14, s.now, n % 2 ? 0.6 : -0.6); if (n % 4 === 0) s.voices([-21, -9, -2, 3 + n / 4], 1.6, 0.17); }),
  ] },
  大三元: { life: 9.6, hit: 6.3, still: 8.8, colors: ['#ffffff', '#2fe07c', '#ff4a3d', '#ffd24a'], draw: daisangen, cues: [
    ...range(3).map((i) => cue(0.3 + i * 1.3, (s) => { s.roar(1, [0, 4, -3][i]!); s.stab([-12 + [0, 4, 7][i]!, [0, 4, 7][i]!], 0.9, 0.12); }, 18)),
    cue(4, (s) => s.riser(1.3, 0.9)),
    ...range(3).map((i) => cue(5.35 + i * 0.16, (s) => { s.impact(0.7 + i * 0.15); s.clack(1.8, i - 1); s.bell([12, 16, 19][i]!, 1.2, 0.18); }, 24)),
    cue(6.3, (s) => { land(s, [-12, 0, 4, 7, 12, 16]); s.pearl(0.8, s.now + 0.2); }, 50),
    ...tail(6.3, 0.22, 11, (s, n) => { s.kick(0.9); if (n % 2) s.clap(0.8); s.stab([0, 4, 7].map((one) => one + [0, 0, 5, 7, 12, 12][n % 6]!), 0.3, 0.13); if (n % 4 === 0) s.roar(0.6, n); }),
  ] },
  大四喜: { life: 9.4, hit: 6.3, still: 8.6, colors: ['#bdf3ff', '#ffffff', '#0a7fb8', '#9be4ff'], draw: daisushi, cues: [
    cue(0.1, (s) => s.wind(6, 1)),
    ...range(4).map((i) => cue(0.6 + i * 0.95, (s) => { s.wind(0.9, 1.3, [0.9, 0, -0.9, 0][i]!); s.taiko(1, -i); s.stab([-24 + i * 2, -12 + i * 2, -5 + i * 2], 0.5, 0.13); }, 18)),
    cue(4.3, (s) => s.riser(1.3, 1.1)),
    // 目に入ると、風が止まる
    cue(5.7, (s) => { s.pearl(0.9); s.voices([0, 7, 12, 16], 2.6, 0.13); }),
    cue(6.3, (s) => land(s, [-12, -5, 0, 7, 14]), 50),
    ...tail(6.3, 0.2, 11, (s, n) => { s.bell([7, 12, 14, 19][n % 4]! + (n > 5 ? 5 : 0), 0.9, 0.16, s.now, [0.8, 0, -0.8, 0][n % 4]); s.taiko(0.7, -(n % 4)); if (n % 5 === 0) s.voices([-5, 0, 7, 14], 1.5, 0.14); }),
  ] },
  小四喜: { life: 8.6, hit: 5.9, still: 7.8, colors: ['#ff9ccb', '#ffffff', '#ffc02e', '#3b8cff'], draw: shosushi, cues: [
    ...range(4).map((i) => cue([0.4, 1.3, 2.2, 3.6][i]!, (s) => { s.pluck([3, 7, 10, 22][i]!, 0.5); s.pluck([10, 14, 15, 27][i]!, 0.4, s.now + 0.12); s.clap(0.5); }, i === 3 ? 0 : 6)),
    ...range(8).map((i) => cue(2.6 + i * 0.25, (s) => s.pluck([10, 12, 15, 12, 19, 15, 22, 24][i]!, 0.22))),
    cue(4.5, (s) => s.wind(2.4, 0.9)),
    ...range(10).map((i) => cue(4.7 + i * 0.09, (s) => s.pluck(3 + [0, 2, 4, 7, 9][i % 5]! + 12 * Math.floor(i / 5), 0.3))),
    cue(5.9, (s) => { s.crash(0.9); s.kick(1); s.stab([-9, 3, 7, 10, 15, 19], 1.6, 0.13); s.pearl(0.9, s.now + 0.1, 3); }, 26),
    ...tail(5.9, 0.14, 14, (s, n) => { s.pluck([15, 19, 22, 27, 22, 19][n % 6]!, 0.34, s.now, Math.sin(n) * 0.7); if (n % 2 === 0) s.kick(0.7); else s.clap(0.5); }),
  ] },
  字一色: { life: 9, hit: 6.6, still: 8.2, colors: ['#f0c050', '#ffffff', '#c3161c', '#ffe2b8'], draw: tsuiso, cues: [
    ...range(18).map((i) => cue(0.2 + i * 0.15, (s) => { s.pluck([-9, -8, -4, -2, 3, 4][(i * 5) % 6]! + (i % 3) * 12, 0.28, s.now, Math.sin(i * 2) * 0.8); if (i % 4 === 0) s.taiko(0.5, -4); })),
    ...range(7).map((i) => cue(3.45 + i * 0.14, (s) => s.clack(1.5, i * 0.25 - 0.75), 7)),
    cue(4.5, (s) => { s.gong(1); s.wind(1.2, 0.4); }, 14),
    // 1 画ずつ書く
    ...range(3).map((i) => cue(5.5 + i * 0.38, (s) => { s.slash(0.45, s.now, 0.4); s.taiko(0.9 + i * 0.15, -i * 2); }, 12)),
    cue(6.6, (s) => land(s, [-24, -12, -8, -5, 4, 16]), 46),
    ...tail(6.6, 0.3, 6, (s, n) => { s.pluck([16, 15, 11, 8, 4, 16][n]!, 0.4); s.pluck([4, 3, -1, -4, -8, -8][n]!, 0.35); s.taiko(0.9, -4); }),
  ] },
  清老頭: { life: 9.4, hit: 6.1, still: 8.6, colors: ['#ffd873', '#fff7d8', '#ff9d2e', '#c01810'], draw: chinroto, cues: [
    ...KNOCKS.map((at, i) => cue(at, (s) => { s.taiko(1.3, -6); s.impact(0.45 + i * 0.12); }, 18 + i * 6)),
    cue(3.9, (s) => { s.creak(1.9); s.riser(2, 0.7); }, 6),
    cue(5, (s) => s.voices([-12, -5, 0, 4, 7], 3.4, 0.17)),
    cue(6.1, (s) => { land(s, [-12, 0, 4, 7, 12]); s.gong(1); }, 42),
    ...tail(6.1, 0.36, 8, (s, n) => { s.stab([[0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19]][n % 4]!, 0.5, 0.13); s.taiko(0.9, 0); if (n % 4 === 0) s.voices([0, 4, 7, 12], 1.8, 0.17); }),
  ] },
  緑一色: { life: 9.2, hit: 5.9, still: 8.4, colors: ['#8cf06a', '#f6ffd8', '#0d8f3c', '#d6ff8f'], draw: ryuiso, cues: [
    cue(0.2, (s) => s.wind(4, 0.35)),
    ...range(16).map((i) => cue(0.4 + i * 0.21, (s) => { s.knock(0.6 + dice(i) * 0.5, i % 7, s.now, Math.sin(i * 1.9) * 0.9); if (i % 3 === 0) s.pluck([-4, 0, 3, 7, 10, 12][i / 3 % 6]!, 0.3); })),
    cue(3.7, (s) => { s.voices([-7, 0, 5, 9], 2.4, 0.13); s.pearl(0.5, s.now + 0.5); }),
    cue(5.9, (s) => { land(s, [-19, -7, 0, 5, 9, 12], 0.95); for (const i of range(6)) s.pluck([5, 9, 12, 17, 21, 24][i]!, 0.3, s.now + 0.15 + i * 0.08); }, 36),
    ...tail(5.9, 0.15, 18, (s, n) => { s.knock(0.9, [0, 7, 4, 9][n % 4]!, s.now, n % 2 ? 0.6 : -0.6); if (n % 2 === 0) s.pluck([17, 21, 24, 29, 24, 21][n / 2 % 6]!, 0.32); if (n % 4 === 0) s.taiko(0.8); }),
  ] },
  九蓮宝燈: { life: 10.4, hit: 6.9, still: 9.6, colors: ['#ffc1dd', '#ffcf70', '#fff7d6', '#f0489a'], draw: churen, cues: [
    cue(0.1, (s) => s.voices([-21, -14], 3, 0.1)),
    ...range(9).map((i) => cue(0.75 + i * 0.44, (s) => { s.bell([3, 5, 7, 10, 12, 15, 17, 19, 22][i]!, 1.8, 0.2, s.now, i / 4 - 1); s.pluck([3, 5, 7, 10, 12, 15, 17, 19, 22][i]! - 12, 0.3); })),
    cue(4.9, (s) => { s.pearl(0.7); s.voices([-9, -2, 3, 7, 10], 3.6, 0.17); }),
    cue(6.9, (s) => { land(s, [-9, 3, 7, 10, 15], 0.9); s.gong(0.8); s.pearl(1, s.now + 0.3, 3); }, 34),
    ...tail(6.9, 0.18, 15, (s, n) => { s.bell([15, 19, 22, 27, 31, 27, 22, 19][n % 8]!, 1, 0.15, s.now, Math.sin(n * 1.3) * 0.8); if (n % 4 === 0) s.voices([-9, 3, 7, 10], 1.5, 0.16); if (n % 2 === 0) s.pluck([3, 7, 10][n / 2 % 3]!, 0.3); }),
  ] },
  四槓子: { life: 8.9, hit: 5.9, still: 8.1, colors: ['#ffb02e', '#fff2a6', '#ff4a10', '#d11a00'], draw: sukantsu, cues: [
    cue(0.1, (s) => s.rumble(5, 0.6)),
    ...DROPS.flatMap((at, i) => [...range(4).map((n) => cue(at + 0.2 + n * 0.09, (s) => { s.clack(1.7); s.taiko(0.6 + n * 0.15, -5 - i); }, 10 + n * 4)), cue(at + 0.5, (s) => s.impact(0.7 + i * 0.15), 26 + i * 8)]),
    cue(4.9, (s) => { s.rumble(3.6, 1.2); s.boom(); s.boom(s.now + 0.25, -0.6); s.boom(s.now + 0.5, 0.6); }, 44),
    cue(5.9, (s) => land(s, [-24, -12, -6, 0, 6], 1.3), 60),
    ...tail(5.9, 0.24, 10, (s, n) => { s.taiko(1.1, -7 + (n % 2) * 2); s.stab([-24, -12, -6 + (n % 4)], 0.3, 0.13); if (n % 3 === 0) s.boom(s.now, n % 2 ? 0.6 : -0.6); }),
  ] },
  天和: { life: 9.8, hit: 6.3, still: 9, colors: ['#ffffff', '#ffe680', '#8fd0ff', '#ffd75a'], draw: tenho, cues: [
    cue(0.2, (s) => s.rumble(1.4, 0.5)),
    cue(1, (s) => { s.voices([-12, 0, 7], 2.6, 0.15); s.wind(2, 0.35); }),
    ...range(14).map((i) => cue(2.3 + i * 0.16, (s) => s.bell([24, 21, 19, 16, 14, 12, 9, 7, 9, 12, 14, 16, 19, 24][i]!, 1.3, 0.13, s.now, i / 6.5 - 1))),
    cue(3.4, (s) => s.voices([-7, 0, 5, 9, 12], 2.4, 0.18)),
    cue(5.6, (s) => s.voices([-12, 0, 4, 7, 12, 16], 3.6, 0.22)),
    cue(6.3, (s) => { land(s, [-12, 0, 4, 7, 12, 16], 0.9); s.gong(0.6); s.pearl(1, s.now + 0.2, 4); }, 30),
    ...tail(6.3, 0.2, 14, (s, n) => { s.bell([24, 28, 31, 36, 31, 28][n % 6]!, 1.2, 0.12, s.now, Math.sin(n) * 0.9); if (n % 5 === 0) s.voices([0, 4, 7, 12, 16 + n / 5], 1.8, 0.21); }),
  ] },
  地和: { life: 9.8, hit: 5.9, still: 9, colors: ['#6fe3ff', '#f2ffff', '#3aa84f', '#1668c9'], draw: chiho, cues: [
    cue(0.3, (s) => { s.rumble(3.8, 0.7); s.voices([-33, -21], 4, 0.16); }),
    cue(1.8, (s) => s.voices([-21, -14, -9], 2.8, 0.14)),
    cue(3, (s) => s.voices([-9, -2, 3, 6], 2.6, 0.15)),
    ...range(14).map((i) => cue(3.2 + i * 0.1, (s) => s.bell(10 + (i % 7) * 2, 0.9, 0.09, s.now, Math.sin(i) * 0.9))),
    cue(5.9, (s) => { land(s, [-21, -9, -2, 3, 7, 15], 1.2); s.voices([-9, 3, 7, 10], 3, 0.18); }, 44),
    ...tail(5.9, 0.4, 8, (s, n) => { s.taiko(0.9, -8); s.voices([[-9, -2, 3], [-5, 2, 7], [-2, 5, 10], [3, 10, 15]][n % 4]!, 0.9, 0.2); s.bell([15, 19, 22, 27][n % 4]!, 1.1, 0.14); }),
  ] },
  数え役満: { life: 8.9, hit: 5.9, still: 8.1, colors: ['#ffd02e', '#ff5a1f', '#3ddc84', '#35b6ff'], draw: kazoe, cues: [
    ...HOPS.map((at, i) => cue(at + 0.24, (s) => { const up = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 24][i]!; s.coin(s.now, i / 6 - 1, 0.16); s.bell(up, 0.5, 0.2); s.stab([up - 12, up - 24], 0.24, 0.12); s.kick(0.9); if ([4, 5, 7, 10].includes(i)) { s.crash(0.5); s.clap(1); } }, [4, 5, 7, 10, 12].includes(i) ? 18 : 5)),
    cue(4.2, (s) => s.riser(0.84, 1)),
    cue(5.9, (s) => { land(s, [-12, 0, 4, 7, 12, 16]); s.pearl(1, s.now + 0.1); for (const i of range(4)) s.boom(s.now + 0.3 + i * 0.4, i / 1.5 - 1); }, 48),
    ...tail(5.9, 0.13, 18, (s, n) => { s.coin(s.now, Math.sin(n) * 0.8, 0.16); if (n % 2 === 0) s.kick(0.9); if (n % 4 === 2) s.clap(1); if (n % 4 === 0) s.stab([0, 4, 7, 12].map((one) => one + n / 4), 0.4, 0.12); }),
  ] },
};

// ---- 見本 ----

const melds = (type: MeldType, ...texts: string[]): Meld[] => texts.map((text) => ({ type, tiles: parse(text) }));
const SAMPLES: Record<string, { hand: string; tile: string; more?: Partial<Win> }> = {
  国士無双: { hand: '119m19p19s1234567z', tile: '1m' },
  四暗刻: { hand: '111m444p777s22299p', tile: '9p' },
  大三元: { hand: '234m99p555666777z', tile: '7z' },
  大四喜: { hand: '55m111222333444z', tile: '5m' },
  小四喜: { hand: '678p11122233344z', tile: '8p' },
  字一色: { hand: '11223344556677z', tile: '7z' },
  清老頭: { hand: '11m999p111999s', tile: '9s', more: { melds: melds('pon', '999m') } },
  緑一色: { hand: '22334466888s666z', tile: '6z' },
  九蓮宝燈: { hand: '11123455678999m', tile: '5m' },
  四槓子: { hand: '44s', tile: '4s', more: { melds: [...melds('ankan', '2222m'), ...melds('minkan', '0555p', '8888p', '7777s')] } },
  天和: { hand: '123m456p789s11222z', tile: '2z', more: { first: true, seat: 0, tsumo: true } },
  地和: { hand: '234m567p345s22888m', tile: '8m', more: { first: true, seat: 1, tsumo: true } },
  数え役満: { hand: '22334455667788m', tile: '8m', more: { riichi: 1, ippatsu: true, tsumo: true } },
};
/** その役満であがった手の見本。役満の名前でなければ null */
export function sampleOf(yaku: string): Win | null {
  if (!Object.hasOwn(SAMPLES, yaku)) return null;
  const { hand, tile, more } = SAMPLES[yaku]!;
  const tiles = parse(hand);
  const kind = kindOf(parse(tile)[0]!);
  return { hand: tiles, melds: [], tile: tiles.filter((one) => kindOf(one) === kind).at(-1)!, tsumo: false, round: 0, seat: 0, ...more };
}
/** ダブロンの見本。自分と対面が、同じ五筒であがる。その名前でなければ null */
export function togetherOf(name: string): Win[] | null {
  if (name !== 'ダブロン') return null;
  const tiles = parse('5p 34p678m234s567s99s 46p123m456m789s11s');
  const tile = tiles[0]!;
  return [0, 2].map((seat, i) => ({ hand: [...tiles.slice(1 + i * 13, 14 + i * 13), tile], melds: [], tile, tsumo: false, round: 0, seat, riichi: 1 }));
}
