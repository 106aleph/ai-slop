// 汚しても読める QR コードの画面。作るのも直すのも、ReScript から作った関数がする
import { make } from '../lib/es6/src/Write.mjs';
import { read } from '../lib/es6/src/Read.mjs';

const $ = (id) => document.getElementById(id);
const canvas = $('code'); const pen = canvas.getContext('2d');
const SIDE = 12; const EDGE = 4;
const LEVELS = { 弱い: 'L', ふつう: 'M', 強い: 'Q', とても強い: 'H' };
const INK = { dark: '#1b2230', light: '#ffffff', coffee: '#7b4a22', fur: '#ffd9a0' };
// 犬。# は目や輪郭、o は毛
const DOG = ['.##.....##.', '#oo#####oo#', '#ooooooooo#', '#oo#ooo#oo#', '#oooo#oooo#', '#ooo###ooo#', '#ooooooooo#', '.##ooooo##.', '...#####...'];
let made; let level = 'H'; let color = 'dark'; let dirt = []; let last;

// 汚れは、明るい色なら白、暗い色なら黒に見える
const dark = (i) => (dirt[i] ? dirt[i] === 'dark' || dirt[i] === 'coffee' : made.cells[i]);

function draw() {
  const n = made.size; canvas.width = canvas.height = (n + EDGE * 2) * SIDE;
  pen.fillStyle = INK.light; pen.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < n * n; i++) {
    const ink = dirt[i] ?? (made.cells[i] ? 'dark' : 'light');
    if (ink === 'light') continue;
    pen.fillStyle = INK[ink]; pen.fillRect((i % n + EDGE) * SIDE, (Math.floor(i / n) + EDGE) * SIDE, SIDE, SIDE);
  }
  const found = read(made.cells.map((_, i) => dark(i)), n);
  const hidden = found.marks.some((seen) => !seen);
  $('read').className = found.text === undefined ? 'bad' : hidden ? 'odd' : '';
  $('mark').textContent = found.text === undefined ? '読めない' : hidden ? '中身は読めるけれど、スマホは気づかない' : '読める';
  $('said').textContent = found.text ?? `${found.why}。`;
  if (found.text !== undefined && hidden) $('said').textContent += '（角の四角い目印が、隠れています）';
  $('blocks').replaceChildren(...found.blocks.map(({ broken, limit, ok }) => {
    const box = document.createElement('div'); box.className = ok ? 'block' : 'block dead';
    box.setAttribute('role', 'img'); box.setAttribute('aria-label', ok ? `${limit} か所まで直せるうち、${broken} か所が壊れている` : '直せない');
    for (let k = 0; k < limit; k++) { const i = document.createElement('i'); if (k < broken) i.className = 'hit'; box.append(i); }
    return box;
  }));
}

function renew() {
  const next = make($('text').value, level);
  if (!next) { $('read').className = 'bad'; $('mark').textContent = '長すぎる'; $('said').textContent = '短くするか、汚れへの強さを下げてください。'; $('blocks').replaceChildren(); return; }
  made = next; dirt = []; draw();
}

const put = (x, y, ink) => { if (x >= 0 && y >= 0 && x < made.size && y < made.size) dirt[y * made.size + x] = ink; };
const where = (event) => { const box = canvas.getBoundingClientRect(); const all = made.size + EDGE * 2; return [(event.clientX - box.left) / box.width * all - EDGE, (event.clientY - box.top) / box.height * all - EDGE]; };
function rub([x0, y0], [x1, y1]) {
  const far = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 0.5) * 2);
  for (let k = 0; k <= far; k++) { const x = x0 + (x1 - x0) * k / far; const y = y0 + (y1 - y0) * k / far; for (const dx of [-0.45, 0.45]) for (const dy of [-0.45, 0.45]) put(Math.floor(x + dx), Math.floor(y + dy), color); }
  draw();
}
canvas.onpointerdown = (event) => { canvas.setPointerCapture(event.pointerId); last = where(event); rub(last, last); };
canvas.onpointermove = (event) => { if (!last) return; const at = where(event); rub(last, at); last = at; };
canvas.onpointerup = canvas.onpointercancel = () => { last = undefined; };

$('dog').onclick = () => {
  const [x0, y0] = [Math.floor((made.size - 11) / 2), Math.floor((made.size - 9) / 2)];
  DOG.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') put(x0 + x, y0 + y, c === '#' ? 'dark' : 'fur'); }));
  draw();
};
$('coffee').onclick = () => {
  const [cx, cy, r] = [Math.random() * made.size, Math.random() * made.size, 4 + Math.random() * 2];
  for (let y = 0; y < made.size; y++) for (let x = 0; x < made.size; x++) { const off = Math.abs(Math.hypot(x - cx, y - cy) - r); if (off < 0.6 || off < 1.3 && Math.random() < 0.3) put(x, y, 'coffee'); }
  draw();
};
// 右下から破れる。読むのに要る目印は、ほかの 3 つの角にある
let torn = 0;
$('tear').onclick = () => {
  torn = dirt.length ? torn + 1 : 1;
  for (let y = 0; y < made.size; y++) for (let x = 0; x < made.size; x++) if ((made.size - x) + (made.size - y) < 3 + torn * 3 + Math.random() * 2) put(x, y, 'light');
  draw();
};
$('clean').onclick = () => { dirt = []; torn = 0; draw(); };
for (const [id, ink] of [['ink', 'dark'], ['white', 'light']]) $(id).onclick = () => { color = ink; $('ink').setAttribute('aria-pressed', String(ink === 'dark')); $('white').setAttribute('aria-pressed', String(ink === 'light')); };
$('save').onclick = () => Object.assign(document.createElement('a'), { href: canvas.toDataURL('image/png'), download: 'slopqr.png' }).click();
$('text').oninput = renew;
for (const name in LEVELS) {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
  one.setAttribute('aria-pressed', String(LEVELS[name] === level));
  one.onclick = () => { level = LEVELS[name]; for (const other of $('levels').children) other.setAttribute('aria-pressed', String(other === one)); renew(); };
  $('levels').append(one);
}
renew();
