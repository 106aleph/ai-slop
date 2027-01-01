// 会議室の画面。空気の計算は、FORTRAN がする
import { DX, HOLES, NX, NY, felt, open } from '../kuki.js';

const $ = (id) => document.getElementById(id); const room = await open(Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0))); const { see } = room;
const canvas = $('room'); const pen = canvas.getContext('2d'); const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SEASONS = { 夏: 34, 春: 20, 冬: 4 }; const [W, H] = [NX * DX, NY * DX]; const EDGE = 0.28;
// 好きな温度は、人によってちがう
const CAST = [['部長', 21, '#8b8f98', '#3b4660'], ['佐藤', 25, '#1b2230', '#1f6fb5'], ['鈴木', 26, '#3a2a22', '#2d8a5f'], ['新人', 27, '#6b4a2c', '#e0a91f'], ['課長', 23, '#1b2230', '#7a4fc4'], ['犬', 20, '#8a5a2b', '#d9a05b'], ['田中', 25, '#3a2a22', '#c75b8a'], ['経理', 27, '#1b2230', '#d9363e'], ['営業', 23, '#6b4a2c', '#3b4660'], ['総務', 26, '#3a2a22', '#4fa3a3']];
const SEATS = [[3.6, 0.95], [2.3, 1.45], [2.3, 3.35], [4.9, 1.45], [4.9, 3.35], [6.4, 1.5], [3.6, 3.85], [1.2, 2.4], [6, 2.4], [6.3, 3.9]];
let season = '夏'; let view = '温度'; let scale = 1; let held; let chosen = -1; let moved = false; let asleep = [];
const on = { エアコン: false, 扇風機: false, 窓1: false, 窓2: false, ドア: false, 換気扇: false, ついたて: false };
const things = { エアコン: { x: 0.35, y: 2.3, angle: 0 }, 扇風機: { x: 1, y: 4.2, angle: -Math.PI / 4 }, ついたて: { x: 5.6, y: 2.2, angle: 0 } };
let people = CAST.slice(0, 7).map(([name], k) => ({ name, k, x: SEATS[k][0], y: SEATS[k][1] }));

const pressed = (one, yes) => one.setAttribute('aria-pressed', String(yes));
function group(box, list, now, tap) { box.replaceChildren(...list.map((name) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name }); pressed(one, name === now); one.onclick = () => { for (const other of box.children) pressed(other, other === one); tap(name); }; return one; })); }
const screen = () => { const { x, y, angle } = things.ついたて; const flat = Math.round(angle / (Math.PI / 2)) % 2; return flat ? [Math.round(x / DX) - 8, Math.round(y / DX) - 1, 16, 2] : [Math.round(x / DX) - 1, Math.round(y / DX) - 8, 2, 16]; };
function set() { room.set({ people: people.map(({ x, y }) => [x, y]), windows: [on.窓1, on.窓2], door: on.ドア, vent: on.換気扇, screens: on.ついたて ? [screen()] : [], outside: SEASONS[season], air: on.エアコン && { ...things.エアコン, want: Number($('want').lastChild.value) }, fan: on.扇風機 && things.扇風機 }); $('want').querySelector('b').textContent = `${$('want').lastChild.value} 度`; $('count').textContent = `${people.length} 人`; }

// 色。温度は青から赤、息は緑から茶色
const mix = (stops, t) => { t = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1); const k = Math.floor(t); return stops[k].map((v, i) => v + (stops[k + 1][i] - v) * (t - k)); };
const HEAT = [[70, 130, 214], [140, 196, 232], [244, 240, 220], [246, 178, 107], [222, 84, 66]]; const AIR = [[226, 244, 232], [214, 224, 160], [202, 170, 96], [140, 98, 70]];
const map = Object.assign(document.createElement('canvas'), { width: NX, height: NY }); const ink = map.getContext('2d'); const image = ink.createImageData(NX, NY);
function paint() { for (let k = 0; k < NX * NY; k++) { const [r, g, b] = view === '温度' ? mix(HEAT, (see.t[k] - 17) / 14) : mix(AIR, (see.c[k] - 420) / 2000); image.data.set([r, g, b, 255], k * 4); } ink.putImageData(image, 0, 0); }

const bits = Array.from({ length: 420 }, () => ({ x: Math.random() * W, y: Math.random() * H, age: Math.random() * 4, trail: [] }));
function drift(time) {
  for (const bit of bits) {
    bit.age -= time / 12; const i = Math.min(NX - 1, Math.floor(bit.x / DX)); const j = Math.min(NY - 1, Math.floor(bit.y / DX)); const k = j * NX + i;
    if (bit.age < 0 || bit.x <= 0 || bit.x >= W || bit.y <= 0 || bit.y >= H || see.solid[k]) { Object.assign(bit, { x: Math.random() * W, y: Math.random() * H, age: 2 + Math.random() * 3, trail: [] }); continue; }
    bit.trail.push(bit.x, bit.y); if (bit.trail.length > 24) bit.trail.splice(0, 2);
    bit.x += (see.u[j * (NX + 1) + i] + see.u[j * (NX + 1) + i + 1]) / 2 * time; bit.y += (see.v[k] + see.v[k + NX]) / 2 * time;
  }
}

const X = (x) => (x + EDGE) * scale; const Y = (y) => (y + EDGE) * scale;
function fit() { const wide = canvas.clientWidth; if (!wide) return; const dots = Math.min(2, devicePixelRatio || 1); scale = wide / (W + EDGE * 2); canvas.width = wide * dots; canvas.height = (H + EDGE * 2) * scale * dots; canvas.style.height = `${(H + EDGE * 2) * scale}px`; pen.setTransform(dots, 0, 0, dots, 0, 0); draw(); }
const box = (color, x, y, w, h, r = 0) => { pen.fillStyle = color; pen.beginPath(); pen.roundRect(X(x), Y(y), w * scale, h * scale, r * scale); pen.fill(); };
const ring = (x, y, r, fill) => { pen.beginPath(); pen.arc(x, y, r, 0, 7); if (fill) { pen.fillStyle = fill; pen.fill(); } pen.stroke(); };
// 体で感じる温度と、息で、機嫌が決まる
function mood(one) { const at = room.feel(one.x, one.y); const now = felt(at); const like = CAST[one.k][1]; asleep[one.k] = at.co2 > (asleep[one.k] ? 1100 : 1250); return now > like + 2 ? '暑い' : now < like - 2 ? '寒い' : asleep[one.k] ? '眠い' : ''; }
function person(one) {
  const [, , hair, cloth] = CAST[one.k]; const r = Math.max(13, scale * 0.24); const feel = mood(one); const t = calm.matches ? 0 : performance.now() / 1000;
  pen.save(); pen.translate(X(one.x) + (feel === '寒い' && t ? Math.sin(t * 40) * 1.2 : 0), Y(one.y)); pen.lineWidth = 2; pen.strokeStyle = '#1b2230'; pen.lineCap = 'round';
  pen.beginPath(); pen.ellipse(0, r * 0.75, r * 1.25, r * 0.62, 0, 0, 7); pen.fillStyle = cloth; pen.fill(); pen.stroke();
  if (one.name === '犬') for (const side of [-1, 1]) { pen.beginPath(); pen.ellipse(side * r * 0.95, -r * 0.1, r * 0.3, r * 0.6, side * -0.3, 0, 7); pen.fillStyle = hair; pen.fill(); pen.stroke(); }
  ring(0, 0, r, one.name === '犬' ? '#d9a05b' : feel === '暑い' ? '#f5a58f' : feel === '寒い' ? '#c9dcf0' : '#f2c9a0');
  if (one.name !== '犬') { pen.beginPath(); pen.arc(0, 0, r, Math.PI * 1.04, Math.PI * 1.96); pen.quadraticCurveTo(0, -r * 0.55, -r * 0.98, -r * 0.1); pen.fillStyle = hair; pen.fill(); pen.stroke(); }
  pen.beginPath(); for (const side of [-1, 1]) { if (feel === '眠い') { pen.moveTo(side * r * 0.2, r * 0.15); pen.lineTo(side * r * 0.55, r * 0.15); } else { pen.moveTo(side * r * 0.36, 0); pen.lineTo(side * r * 0.36, r * 0.18); } } pen.stroke();
  pen.beginPath(); if (feel === '暑い') pen.ellipse(0, r * 0.55, r * 0.2, r * 0.22, 0, 0, 7); else if (feel === '寒い') { pen.moveTo(-r * 0.35, r * 0.5); for (let k = 1; k <= 4; k++) pen.lineTo(-r * 0.35 + k * r * 0.175, r * (k % 2 ? 0.62 : 0.5)); } else if (feel === '') pen.arc(0, r * 0.3, r * 0.3, 0.4, Math.PI - 0.4); pen.stroke();
  if (feel === '暑い') { pen.fillStyle = '#3d8fe0'; for (const [dx, dy] of [[-1.15, -0.5], [1.2, -0.2]]) { const fall = t ? (t * 0.8 + dx) % 1 * 0.5 : 0; pen.beginPath(); pen.moveTo(dx * r, (dy - 0.35 + fall) * r); pen.quadraticCurveTo((dx + 0.28) * r, (dy + 0.1 + fall) * r, dx * r, (dy + 0.12 + fall) * r); pen.quadraticCurveTo((dx - 0.28) * r, (dy + 0.1 + fall) * r, dx * r, (dy - 0.35 + fall) * r); pen.fill(); } }
  if (feel === '眠い') { pen.fillStyle = '#1b2230'; pen.textBaseline = 'middle'; for (let k = 0; k < 3; k++) { const up = t ? (t * 0.4 + k / 3) % 1 : k / 3; pen.globalAlpha = 1 - up; pen.font = `700 ${r * (0.6 + up * 0.5)}px sans-serif`; pen.fillText('z', r * (0.9 + up * 0.6), -r * (0.5 + up * 1.3)); } pen.globalAlpha = 1; }
  pen.textAlign = 'center'; pen.textBaseline = 'top'; pen.font = `700 ${Math.max(11, r * 0.72)}px "BIZ UDPGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif`; pen.lineWidth = 4; pen.strokeStyle = '#fffdf6'; pen.fillStyle = '#1b2230'; pen.strokeText(one.name, 0, r * 1.4); pen.fillText(one.name, 0, r * 1.4); pen.restore();
}
function arrow(name, color) { const { x, y, angle } = things[name]; const r = Math.max(15, scale * 0.25); pen.save(); pen.translate(X(x), Y(y)); pen.lineWidth = 2; pen.strokeStyle = '#1b2230'; pen.lineJoin = 'round'; pen.save(); pen.rotate(angle); pen.beginPath(); pen.moveTo(r * 1.15, -r * 0.5); pen.lineTo(r * 1.9, 0); pen.lineTo(r * 1.15, r * 0.5); pen.closePath(); pen.fillStyle = color; pen.fill(); pen.stroke(); if (name === 'エアコン') { pen.fillStyle = '#fff'; pen.beginPath(); pen.roundRect(-r * 0.7, -r * 1.2, r * 1.5, r * 2.4, 4); pen.fill(); pen.stroke(); pen.beginPath(); for (const dx of [0.1, 0.45]) { pen.moveTo(r * dx, -r * 0.9); pen.lineTo(r * dx, r * 0.9); } pen.stroke(); pen.restore(); } else { pen.restore(); ring(0, 0, r, '#fff'); const t = calm.matches ? 0 : performance.now() / 90; for (let k = 0; k < 3; k++) { pen.beginPath(); pen.ellipse(Math.cos(t + k * 2.09) * r * 0.48, Math.sin(t + k * 2.09) * r * 0.48, r * 0.42, r * 0.2, t + k * 2.09, 0, 7); pen.fillStyle = '#4fa3a3'; pen.fill(); } ring(0, 0, r * 0.18, '#1b2230'); } pen.restore(); }
const items = () => [...people, ...['エアコン', '扇風機', 'ついたて'].filter((name) => on[name]).map((name) => things[name])];
function draw() {
  pen.fillStyle = '#4a5363'; pen.fillRect(0, 0, canvas.clientWidth, (H + EDGE * 2) * scale); pen.imageSmoothingEnabled = true; pen.drawImage(map, X(0), Y(0), W * scale, H * scale);
  // 風の筋
  pen.lineCap = 'round'; pen.lineWidth = Math.max(1, scale * 0.018); for (const { trail } of bits) if (trail.length > 4) { pen.strokeStyle = 'rgb(27 34 48 / .3)'; pen.beginPath(); pen.moveTo(X(trail[0]), Y(trail[1])); for (let k = 2; k < trail.length; k += 2) pen.lineTo(X(trail[k]), Y(trail[k + 1])); pen.stroke(); }
  for (const [name, kind, k] of [['窓1', '窓', 0], ['窓2', '窓', 1], ['ドア', 'ドア', 0], ['換気扇', '換気扇', 0]]) { const [side, from, to] = HOLES[kind][k]; const [a, b] = [from * DX, (to - from) * DX]; const color = on[name] ? '#fffdf6' : { 窓: '#8fb9cf', ドア: '#a0653a', 換気扇: '#8b93a3' }[kind]; if (side === '左') box(color, -EDGE, a, EDGE, b); else if (side === '右') box(color, W, a, EDGE, b); else box(color, a, H, b, EDGE); }
  // 机は、風のじゃまをしない
  pen.lineWidth = 2; pen.strokeStyle = '#1b2230'; box('#e9d7b4', 2.85, 1.55, 1.5, 1.75, 0.12); pen.stroke(); box('#fff', 3.1, 1.9, 0.3, 0.4); pen.stroke(); box('#fff', 3.7, 2.5, 0.3, 0.4); pen.stroke();
  if (on.ついたて) { const [x, y, w, h] = screen(); box('#6b4f8a', x * DX, y * DX, w * DX, h * DX, 0.04); pen.stroke(); }
  for (const one of people) person(one); if (on.エアコン) arrow('エアコン', see.tset[0] < SEASONS[season] ? '#8fc7e8' : '#f4b183'); if (on.扇風機) arrow('扇風機', '#bfe6e0');
  const one = items()[chosen]; if (one && document.activeElement === canvas) { pen.lineWidth = 4; pen.strokeStyle = '#1f5fd1'; ring(X(one.x), Y(one.y), Math.max(24, scale * 0.42)); }
}
let told = 0;
function tell() {
  const feels = people.map(mood); const count = ['暑い', '寒い', '眠い'].map((what) => [what, feels.filter((feel) => feel === what).length]).filter(([, n]) => n); const minutes = Math.floor(see.clock[0] / 60);
  $('clock').textContent = `会議 ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
  const text = count.length ? count.map(([what, n]) => `${what} ${n} 人`).join('、') : minutes < 3 ? '' : '全員、ちょうどいい。会議の中身は、わかりません。'; if ($('said').textContent !== text) $('said').textContent = text;
}

const where = (event) => { const at = canvas.getBoundingClientRect(); return [(event.clientX - at.left) / scale - EDGE, (event.clientY - at.top) / scale - EDGE]; };
const inside = (one) => { one.x = Math.min(W - 0.25, Math.max(0.25, one.x)); one.y = Math.min(H - 0.25, Math.max(0.25, one.y)); };
const turn = (one) => { one.angle += one === things.ついたて ? Math.PI / 2 : Math.PI / 4; };
canvas.onpointerdown = (event) => { const [x, y] = where(event); const near = items().map((one, k) => [Math.hypot(one.x - x, one.y - y), one, k]).sort((a, b) => a[0] - b[0])[0]; if (!near || near[0] * scale > Math.max(30, scale * 0.5)) return; held = near[1]; chosen = near[2]; moved = false; canvas.setPointerCapture(event.pointerId); };
canvas.onpointermove = (event) => { if (!held) return; const [x, y] = where(event); if (!moved && Math.hypot(held.x - x, held.y - y) * scale < 8) return; moved = true; Object.assign(held, { x, y }); inside(held); set(); };
canvas.onpointerup = canvas.onpointercancel = () => { if (held && !moved && held.angle !== undefined) { turn(held); set(); } held = undefined; };
canvas.addEventListener('touchstart', (event) => { if (held) event.preventDefault(); }, { passive: false });
canvas.onkeydown = (event) => { const list = items(); const step = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[event.key]; const one = list[chosen]; if (event.key === ' ') chosen = (chosen + 1) % list.length; else if (step && one) { one.x += step[0]; one.y += step[1]; inside(one); } else if (event.key === 'Enter' && one?.angle !== undefined) turn(one); else return; event.preventDefault(); set(); };

group($('seasons'), Object.keys(SEASONS), season, (name) => { season = name; set(); }); group($('views'), ['温度', '吐いた息'], view, (name) => { view = name; });
$('switches').replaceChildren(...Object.keys(on).map((name) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name.replace(/(\d)/, ' $1') }); pressed(one, on[name]); one.onclick = () => { on[name] = !on[name]; pressed(one, on[name]); set(); }; return one; }));
$('want').lastChild.oninput = set;
$('less').onclick = () => { if (people.length > 1) people.pop(); set(); }; $('more').onclick = () => { const k = CAST.findIndex((_, i) => !people.some((one) => one.k === i)); if (k >= 0) people.push({ name: CAST[k][0], k, x: SEATS[k][0], y: SEATS[k][1] }); set(); };
$('again').onclick = () => { asleep = []; room.ready(); tell(); };

let old; let owed = 0;
function tick(now) {
  requestAnimationFrame(tick); const past = Math.min(0.05, (now - (old ?? now)) / 1000); old = now;
  // 1 秒で、30 秒進む。間に合わない機械では、少し遅れる
  owed = Math.min(12, owed + past * 150); const until = performance.now() + 11; while (owed >= 1 && performance.now() < until) { room.step(1); owed--; }
  drift(past * 1.6); paint(); draw(); if (now - told > 500) { told = now; tell(); }
}
set(); room.ready(); paint(); new ResizeObserver(() => { if (Math.abs(canvas.clientWidth - scale * (W + EDGE * 2)) > 1) fit(); }).observe(canvas); fit(); tell(); requestAnimationFrame(tick);
