// 後ろから読むお絵かきの画面。文を読んで動かすのは、手で書いた WebAssembly がする
import { load, frame, paint, svg } from '../kame.js';

const $ = (id) => document.getElementById(id);
const draw = await load(Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0)));
const texts = JSON.parse($('texts').textContent);
const canvas = $('paper'); const pen = canvas.getContext('2d');
const NAMES = { sikaku: '四角', hana: '花', uzu: 'うず', ki: '木', yuki: '雪', hanabi: '花火', inu: '犬' };
// 押すと、文に入る。色は、カメ、ペン、くりかえし、計算
const WORDS = { '#2d9d5f': ['すすむ', 'みぎ', 'ひだり', 'まんなか', 'おぼえる', 'もどる'], '#d9363e': ['いろ', 'くろ', 'ふとさ', 'ペンをあげる', 'ペンをおろす'], '#1f5fd1': ['かい', 'くりかえす', 'なんかいめ', 'もし', 'でなければ', 'ここまで', 'ことば', 'おわり'], '#7a4fc4': ['たす', 'ひく', 'かける', 'わる', 'あまり', 'より大きい', 'より小さい', 'と同じ', 'おなじもの', 'すてる', 'いれかえる', 'ひとつ下', 'さいころ', 'ルート', 'サイン', 'いう'] };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let now; let done = 0; let view; let seed = 2687; let moving;

function turtle(x, y, head, scale) {
  pen.save(); pen.translate(x, y); pen.rotate(head); pen.scale(scale, scale);
  pen.fillStyle = '#3f8f45';
  for (const [a, b] of [[-11, -9], [11, -9], [-11, 9], [11, 9]]) { pen.beginPath(); pen.ellipse(a, b, 5, 4, 0, 0, 7); pen.fill(); }
  pen.beginPath(); pen.arc(0, -18, 6, 0, 7); pen.fill();
  pen.fillStyle = '#2d6f3a'; pen.strokeStyle = '#1b2230'; pen.lineWidth = 2; pen.beginPath(); pen.ellipse(0, 0, 11, 14, 0, 0, 7); pen.fill(); pen.stroke();
  pen.strokeStyle = '#8fc76a'; pen.beginPath(); pen.moveTo(0, -12); pen.lineTo(0, 12); pen.moveTo(-9, 0); pen.lineTo(9, 0); pen.stroke();
  pen.restore();
}

// from 本めから to 本めまでを、紙にかき足す
function ink(from, to) {
  pen.lineCap = 'round';
  for (let i = from; i < to; i++) {
    const [x0, y0, x1, y1, color, wide] = now.lines[i];
    pen.strokeStyle = paint(color); pen.lineWidth = wide; pen.beginPath(); pen.moveTo(x0, y0); pen.lineTo(x1, y1); pen.stroke();
  }
}

// かき終わった線は、別の紙にためておく。カメだけを毎回かき直す
const kept = document.createElement('canvas'); kept.width = kept.height = 1000;
const keep = kept.getContext('2d');
function show(upto) {
  const [x, y, w, h] = view; const k = 1000 / Math.max(w, h);
  const place = () => pen.setTransform(k, 0, 0, k, 500 - (x + w / 2) * k, 500 - (y + h / 2) * k);
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, 1000, 1000);
  if (done) pen.drawImage(kept, 0, 0);
  place(); ink(done, upto);
  pen.setTransform(1, 0, 0, 1, 0, 0);
  keep.clearRect(0, 0, 1000, 1000); keep.drawImage(canvas, 0, 0);
  done = upto;
  const last = now.lines[upto - 1]; const end = upto === now.lines.length;
  const at = end || !last ? now.turtle : { x: last[2], y: last[3] };
  const head = end || !last ? now.turtle.head * Math.PI / 180 : Math.atan2(last[2] - last[0], last[1] - last[3]);
  turtle(500 + (at.x - x - w / 2) * k, 500 + (at.y - y - h / 2) * k, head, 2);
}

function run(slowly) {
  const next = draw($('source').value, seed);
  $('said').className = next.error ? 'bad' : '';
  $('said').textContent = next.error ? `${next.error.row ? `${next.error.row} 行目: ` : ''}${next.error.why}` : next.said.length ? `カメ「${next.said.slice(0, 12).map((n) => Math.round(n * 1000) / 1000).join('、')}${next.said.length > 12 ? '……' : ''}」` : next.left ? `使わなかった数が、${next.left} つ残っています` : '';
  // 打っている途中のまちがいでは、前の絵を残す
  if (next.error && !next.lines.length && now) return;
  now = next; done = 0; view = frame(now.lines); cancelAnimationFrame(moving);
  if (!slowly || calm) { show(now.lines.length); return; }
  const from = performance.now(); const time = Math.min(4000, 400 + now.lines.length * 30);
  const step = (at) => { const part = Math.min(1, Math.max(0, at - from) / time); show(Math.floor(now.lines.length * part)); if (part < 1) moving = requestAnimationFrame(step); };
  step(from);
}

for (const name in NAMES) {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: NAMES[name] });
  one.onclick = () => { $('source').value = texts[name]; run(true); };
  $('works').append(one);
}
for (const color in WORDS) for (const word of WORDS[color]) {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: word });
  one.style.setProperty('--c', color);
  one.onclick = () => {
    const box = $('source'); const at = box.selectionStart; const before = box.value.slice(0, at);
    box.setRangeText(`${/\S$/.test(before) ? ' ' : ''}${word} `, at, box.selectionEnd, 'end'); box.focus(); run(false);
  };
  $('words').append(one);
}
$('source').oninput = () => run(false);
$('again').onclick = () => { seed = Math.floor(Math.random() * 1e9); run(true); };
$('save').onclick = () => {
  const url = URL.createObjectURL(new Blob([svg(now.lines)], { type: 'image/svg+xml' }));
  Object.assign(document.createElement('a'), { href: url, download: 'slopkame.svg' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$('source').value = texts.hana; run(true);
