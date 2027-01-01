// 雪の結晶の画面。育てるのは、D から作った WebAssembly がする
const $ = (id) => document.getElementById(id);
const bytes = Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0));
const { exports: sky } = (await WebAssembly.instantiate(bytes)).instance;
const P = sky.width(); const canvas = $('snow'); canvas.width = canvas.height = P; const pen = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const WHO = ['部長', 'ポチ', '会議室', '月曜日', '台所', '倉庫', '終電', '有休', '議事録', 'プリン'];
let done = false; let target = 0; let shown; let dirty = true; let touched = false; let [drift, swing, middle, pace] = [0, 3, -15, 9]; const box = [];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function weather() {
  const [cold, damp] = [Number($('cold').value), Number($('damp').value)];
  $('coldness').textContent = `${cold} 度`; $('dampness').textContent = `${damp}%`; sky.weather(cold, damp / 100);
}
// うまりぐあいで、形の名前が決まる
const shape = () => { const full = sky.filled(); return touched ? '欠けた雪' : full > 72 ? '板' : full > 61 ? '星' : full > 45 ? '羽' : '枝'; };
function start() {
  done = touched = false; target = 0; shown = undefined; $('name').textContent = '';
  if (pressed('whim')) { drift = Math.random() * 99; swing = 1 + Math.random() * 5; middle = -15 + Math.random() * 4 - 2; pace = 6 + Math.random() * 9; }
  weather(); sky.start(); dirty = true; if (calm.matches) { while (grow()); finish(); } mark();
}
const pressed = (id) => $(id).getAttribute('aria-pressed') === 'true';
// 天気まかせでは、育つ間に、温度と湿り気がゆっくり変わる
let count = 0;
function grow() {
  if (pressed('whim') && count++ % 8 === 0) { const t = drift + sky.grown() / pace; $('cold').value = middle + swing * Math.sin(t); $('damp').value = 60 + 40 * Math.sin(t * 1.7 + 1); weather(); }
  return sky.step();
}
function finish() {
  done = true; paint(); const title = `${pick(WHO)}の${shape()}`; $('name').textContent = title;
  const small = Object.assign(document.createElement('canvas'), { width: 360, height: 360 }); small.getContext('2d').drawImage(canvas, 0, 0, 360, 360);
  const one = { title, src: small.toDataURL('image/webp', 0.9), full: pen.getImageData(0, 0, P, P) }; shown = one; box.unshift(one); box.length = Math.min(box.length, 12); mark();
}
function mark() {
  $('box').replaceChildren(...box.map((one) => {
    const button = Object.assign(document.createElement('button'), { type: 'button' }); button.append(Object.assign(new Image(), { src: one.src, alt: one.title })); button.setAttribute('aria-pressed', String(one === shown));
    button.onclick = () => { shown = one; done = true; pen.putImageData(one.full, 0, 0); $('name').textContent = one.title; mark(); $('box').children[box.indexOf(one)].focus(); }; return button;
  }));
}
function paint() { pen.putImageData(new ImageData(new Uint8ClampedArray(sky.memory.buffer, sky.paint(), P * P * 4), P, P), 0, 0); dirty = false; }

let old = 0;
function tick(now) {
  requestAnimationFrame(tick); const past = Math.min(0.05, (now - old) / 1000); old = now;
  if (!done && !pressed('stop')) {
    // 乾いた空では何千回もかかるので、大きさが同じ速さで増えるように、回数を変える
    target += past * 7; const until = performance.now() + 9; let alive = 1;
    while (sky.grown() < target && alive && performance.now() < until) alive = grow();
    target = Math.min(target, sky.grown() + 2); dirty = true; if (!alive) { finish(); return; }
  }
  if (dirty && !shown) paint();
}
const breathe = (event) => {
  if (event.type === 'pointermove' && !event.buttons) return; if (shown) return;
  const at = canvas.getBoundingClientRect(); sky.breathe((event.clientX - at.left) / at.width * P, (event.clientY - at.top) / at.height * P, 9); touched = true; target = Math.min(target, sky.grown()); dirty = true;
};
canvas.onpointerdown = canvas.onpointermove = breathe;
for (const id of ['cold', 'damp']) $(id).oninput = () => { $('whim').setAttribute('aria-pressed', 'false'); weather(); };
for (const id of ['whim', 'stop']) $(id).onclick = () => $(id).setAttribute('aria-pressed', String(!pressed(id)));
$('new').onclick = start;
$('save').onclick = () => { const link = document.createElement('a'); link.download = `${$('name').textContent || '育ちかけの雪'}.png`; link.href = canvas.toDataURL('image/png'); link.click(); };
start(); requestAnimationFrame(tick);
