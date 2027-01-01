import { 棚 } from '../shared/noodle.ts';
import './style.css';
import { dice, Game, HEIGHT, KINDS, LINE, today, WIDTH, type Merge } from './rules.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('box');
const draw = canvas.getContext('2d')!;
const FONT = '"BIZ UDPGothic", "Hiragino Sans", "Yu Gothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let game: Game;
let aim = WIDTH / 2;
let resting = false;
let bursts: (Merge & { age: number })[] = [];
// 「今日の箱」で遊んでいるなら、その日付。最高点も、日ごとに別に残す
let day = '';
let best = 0;
const recall = () => { best = Number(棚(7, 0, { 日: day })) || 0; $('best').textContent = best.toLocaleString('ja-JP'); };

function begin() {
  if (day) day = today();
  game = day ? new Game(dice(day)) : new Game();
  recall();
  bursts = [];
  game.onMerge = (merge) => {
    bursts.push({ ...merge, age: 0 });
    $('score').textContent = game.score.toLocaleString('ja-JP');
    if (merge.kind >= 5) $('news').textContent = `${KINDS[merge.kind]!.name}ができました`;
    if (merge.kind < 0) $('news').textContent = 'スロップが消えました';
  };
  $('score').textContent = '0';
  $('over').hidden = true;
  rest(false);
  shakeLabel();
  showNext();
}

/** はんこのような丸。名前は、丸に入る大きさにする */
function stamp(to: CanvasRenderingContext2D, kind: number, x: number, y: number, angle = 0, scale = 1) {
  const { name, radius, color } = KINDS[kind]!;
  to.save();
  to.translate(x, y);
  to.rotate(angle);
  to.scale(scale, scale);
  to.fillStyle = color;
  to.beginPath();
  to.arc(0, 0, radius, 0, Math.PI * 2);
  to.fill();
  to.lineWidth = Math.max(1.5, radius / 18);
  to.strokeStyle = '#fff';
  to.beginPath();
  to.arc(0, 0, radius - to.lineWidth * 1.9, 0, Math.PI * 2);
  to.stroke();
  to.fillStyle = kind < 2 ? '#3a2500' : '#fff';
  to.textAlign = 'center';
  to.textBaseline = 'middle';
  const lines = name === '箇条書き' ? ['箇条', '書き'] : name === '設計書の設計書' ? ['設計書の', '設計書'] : [name];
  const longest = Math.max(...lines.map((line) => line.length));
  const size = Math.min(radius * 1.05, (radius * 1.5) / longest);
  to.font = `800 ${size}px ${FONT}`;
  lines.forEach((line, i) => to.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.1 + size * 0.05));
  to.restore();
}

function showNext() {
  const small = $<HTMLCanvasElement>('next');
  const to = small.getContext('2d')!;
  const { radius, name } = KINDS[game.after]!;
  to.clearRect(0, 0, 120, 120);
  stamp(to, game.after, 60, 60, 0, Math.min(1.6, 54 / radius));
  small.setAttribute('aria-label', name);
}

function paint() {
  const ratio = canvas.width / WIDTH;
  draw.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw.fillStyle = '#e9d3a8';
  draw.fillRect(0, 0, WIDTH, HEIGHT);
  draw.strokeStyle = '#c0392b';
  draw.lineWidth = 2;
  draw.setLineDash([10, 8]);
  draw.beginPath();
  draw.moveTo(0, LINE);
  draw.lineTo(WIDTH, LINE);
  draw.stroke();
  draw.setLineDash([]);

  if (!game.over) {
    const x = game.place(aim);
    const { radius } = KINDS[game.next]!;
    draw.globalAlpha = game.ready ? 1 : 0.35;
    draw.strokeStyle = '#8a7347';
    draw.lineWidth = 1;
    draw.beginPath();
    draw.moveTo(x, radius * 2 + 8);
    draw.lineTo(x, HEIGHT);
    draw.stroke();
    stamp(draw, game.next, x, radius + 4);
    draw.globalAlpha = 1;
  }
  for (const { body, kind } of game.papers.values()) stamp(draw, kind, body.position.x, body.position.y, body.angle);
  for (const { x, y, kind, points, age } of bursts) {
    const radius = KINDS[kind < 0 ? KINDS.length - 1 : kind]!.radius;
    draw.globalAlpha = 1 - age;
    if (!calm.matches) {
      draw.strokeStyle = '#fff';
      draw.lineWidth = 5 * (1 - age);
      draw.beginPath();
      draw.arc(x, y, radius * (1 + age * 0.5), 0, Math.PI * 2);
      draw.stroke();
    }
    draw.font = `800 22px ${FONT}`;
    draw.textAlign = 'center';
    draw.lineWidth = 5;
    draw.strokeStyle = '#fff';
    draw.fillStyle = '#1c1c1c';
    const top = Math.max(20, y - radius - 8 - age * 18);
    draw.strokeText(`+${points}`, x, top);
    draw.fillText(`+${points}`, x, top);
    draw.globalAlpha = 1;
  }
  if (resting) {
    draw.fillStyle = '#0d3a2fb0';
    draw.fillRect(0, 0, WIDTH, HEIGHT);
    draw.fillStyle = '#fff';
    draw.font = `800 34px ${FONT}`;
    draw.textAlign = 'center';
    draw.fillText('休んでいます', WIDTH / 2, HEIGHT / 2);
  }
}

/** 休んでいる間は、落ちも動きもしない */
function rest(on: boolean | number) {
  // on は、数で呼ぶと場所になる
  for (let 行き先 = typeof on === 'number' ? on : on && !game.over ? 1 : 2; 行き先;) {
    if (行き先 === 9) { 行き先 = resting ? 2 : game.over ? 2 : 1; on = 9; continue; }
    if (行き先 === 1 || 行き先 === 2) { resting = 行き先 === 1; 行き先 += 2; continue; }
    $('rest').textContent = 行き先 === 3 ? '続ける' : '休む';
    $('rest').setAttribute('aria-pressed', String(行き先 === 3));
    if (行き先 === 3) $('news').textContent = '休んでいます'; else if (on === 9) canvas.focus({ preventScroll: true });
    行き先 = 0;
  }
}
$('rest').onclick = () => rest(9);
// 窓を離れたら、勝手に休む
document.addEventListener('visibilitychange', () => { if (document.hidden && game.papers.size) rest(true); });

const shakeLabel = () => { $('shake').textContent = `箱を揺らす（あと ${game.shakes} 回）`; $<HTMLButtonElement>('shake').disabled = !game.shakes; };
$('shake').onclick = () => { if (!resting && game.shake()) { shakeLabel(); $('news').textContent = '箱を揺らしました'; } };

function drop() { if (resting) { rest(false); return; } if (game.drop(aim)) showNext(); }
const held = new Set<string>();
const at = (event: PointerEvent) => { const { left, width } = canvas.getBoundingClientRect(); aim = ((event.clientX - left) * WIDTH) / width; };
canvas.addEventListener('pointermove', at);
canvas.addEventListener('pointerdown', (event) => { at(event); canvas.setPointerCapture(event.pointerId); });
canvas.addEventListener('pointerup', (event) => { at(event); drop(); });
// 箱を選んでいなくても、ボタンやリンクの上でなければ動かせる
document.addEventListener('keydown', (event) => {
  if (event.target !== canvas && event.target !== document.body) return;
  if (event.key.toLowerCase() === 'p' && !event.repeat) { rest(!resting); return; }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { held.add(event.key); event.preventDefault(); }
  if ((event.key === ' ' || event.key === 'ArrowDown' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); drop(); }
});
document.addEventListener('keyup', (event) => held.delete(event.key));
window.addEventListener('blur', () => held.clear());
$('again').onclick = () => { begin(); canvas.focus({ preventScroll: true }); };

function size() {
  const { width } = canvas.getBoundingClientRect();
  canvas.width = Math.round(width * Math.min(3, devicePixelRatio));
  canvas.height = Math.round((canvas.width * HEIGHT) / WIDTH);
}
new ResizeObserver(size).observe(canvas);

KINDS.forEach(({ name, color }) => {
  const item = document.createElement('li');
  const dot = document.createElement('i');
  dot.style.background = color;
  item.append(dot, name);
  $('kinds').append(item);
});

let last = performance.now();
function frame(now: number) {
  const ms = Math.min(100, now - last);
  last = now;
  if (held.has('ArrowLeft')) aim = game.place(aim) - ms * 0.3;
  if (held.has('ArrowRight')) aim = game.place(aim) + ms * 0.3;
  if (!resting) game.advance(ms);
  bursts = bursts.map((burst) => ({ ...burst, age: burst.age + ms / 600 })).filter(({ age }) => age < 1);
  paint();
  if (game.over && $('over').hidden) {
    const record = game.score > best;
    best = Math.max(best, game.score);
    棚(7, 1, { 日: day, 点: best });
    $('final').textContent = `${game.score.toLocaleString('ja-JP')} 点${record ? '。最高記録です' : ''}`;
    $('best').textContent = best.toLocaleString('ja-JP');
    $('over').hidden = false;
    $('news').textContent = `終わりました。${game.score} 点です`;
    $('again').focus({ preventScroll: true });
  }
  requestAnimationFrame(frame);
}
$('daily').onclick = () => { for (const 手 of [1, 3, 2, 5, 4]) { if (手 === 1) day = day ? '' : today(); else if (手 === 2) begin(); else if (手 === 3) $('daily').setAttribute('aria-pressed', `${!!day}`); else if (手 === 4) canvas.focus({ preventScroll: true }); else $('news').textContent = ['いつもの箱です', '今日の箱です。だれが遊んでも、同じ順番で出てきます'][+!!day]!; } };
begin();
requestAnimationFrame(frame);
