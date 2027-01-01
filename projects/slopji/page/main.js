// 自分の字のフォントを作る画面。線からフォントを組み立てるのは、AssemblyScript がする
import { curve, load, tidy } from '../ji.js';

const $ = (id) => document.getElementById(id);
const build = await load(Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0)));
const SETS = {
  ひらがな: 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん、。？！ー',
  カタカナ: 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン「」・',
  英数字: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!?.,-',
  漢字: '念為一旦確認後日対応皇紀年月犬人本番障害再起動仕様',
};
const mihon = () => Object.fromEntries(Object.entries(JSON.parse($('mihon').textContent)).map(([char, strokes]) => [char, strokes.map((points) => curve(points))]));
const KEY = 'slopji';
const canvas = $('pad'); const pen = canvas.getContext('2d');
let drawings = mihon(); let set = 'ひらがな'; let char = 'あ'; let brush = '筆'; let stroke; let last; let font; let face; let names = 0;
// このブラウザーに覚えておく。覚えられない設定でも、使えるように
try { const kept = JSON.parse(localStorage.getItem(KEY)); if (kept && typeof kept === 'object') drawings = kept; } catch { /* 覚えていない */ }

function group(box, list, now, tap) {
  box.replaceChildren(...list.map((name) => {
    const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    one.setAttribute('aria-pressed', String(name === now));
    one.onclick = () => { for (const other of box.children) other.setAttribute('aria-pressed', String(other === one)); tap(name); };
    return one;
  }));
}

function dab(a, b) {
  pen.lineCap = 'round'; pen.strokeStyle = pen.fillStyle = '#1b2230';
  // 太さが変わるので、少しずつ丸を置く
  const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 800 / 2));
  for (let k = 0; k <= count; k++) { const [x, y, w] = a.map((v, i) => v + (b[i] - v) * k / count); pen.beginPath(); pen.arc(x * 800, y * 800, w * 400, 0, 7); pen.fill(); }
}
function paint() {
  pen.clearRect(0, 0, 800, 800);
  pen.strokeStyle = '#e3ddca'; pen.lineWidth = 3; pen.setLineDash([14, 12]); pen.beginPath(); pen.moveTo(400, 0); pen.lineTo(400, 800); pen.moveTo(0, 400); pen.lineTo(800, 400); pen.stroke(); pen.setLineDash([]);
  // 下書き。なぞっても、なぞらなくてもいい
  pen.fillStyle = '#e6e0d0'; pen.textAlign = 'center'; pen.textBaseline = 'alphabetic'; pen.font = '700px "Yu Kyokasho", "Klee", "BIZ UDGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif'; pen.fillText(char, 400, 660);
  for (const points of drawings[char] ?? []) points.forEach((point, i) => dab(points[Math.max(0, i - 1)], point));
}

function renew() {
  font = build($('name').value, drawings);
  // 同じ名前だと、前のフォントが残ることがあるので、毎回ちがう名前で読みこむ
  const name = `slopji${names++}`; const next = new FontFace(name, font);
  next.load().then(() => { document.fonts.add(next); $('try').style.fontFamily = $('chars').style.fontFamily = `${name}, "BIZ UDPGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif`; if (face) document.fonts.delete(face); face = next; }, () => { $('said').textContent = 'フォントを読みこめませんでした。'; });
  try { localStorage.setItem(KEY, JSON.stringify(drawings)); } catch { /* 覚えられなくても、保存はできる */ }
  for (const one of $('chars').children) { one.classList.toggle('done', Boolean(drawings[one.textContent]?.length)); one.setAttribute('aria-label', `${one.textContent}${drawings[one.textContent]?.length ? '（書いた）' : ''}`); }
  const count = Object.values(drawings).filter((strokes) => strokes.length).length;
  $('said').textContent = count ? `${count} 字。点々や丸、小さい字は、勝手にできます。` : 'まだ 1 字もありません。';
  $('save').disabled = !count;
}

function choose(next) { char = next; for (const one of $('chars').children) { one.setAttribute('aria-pressed', String(one.textContent === char)); } paint(); }
function open(name) { set = name; group($('chars'), [...SETS[set]], char, choose); choose([...SETS[set]].find((c) => !drawings[c]?.length) ?? SETS[set][0]); renew(); }

const where = (event) => { const box = canvas.getBoundingClientRect(); return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]; };
function add(event) {
  const [x, y] = where(event); const wide = Number($('wide').value); let w = wide;
  if (last && brush === '筆') {
    // 速く動かすと細く、止まると太く。ペンの強さがわかるときは、それを使う
    const fast = Math.hypot(x - last.x, y - last.y) / Math.max(1, event.timeStamp - last.time) * 1000;
    const goal = event.pointerType === 'pen' && event.pressure ? wide * (0.3 + event.pressure * 1.4) : wide * Math.max(0.35, 1.25 - fast * 0.35);
    w = last.w + (goal - last.w) * 0.25;
  }
  if (last && Math.hypot(x - last.x, y - last.y) < 0.004) return;
  const point = [Math.min(1.05, Math.max(-0.05, x)), Math.min(1.05, Math.max(-0.05, y)), w];
  if (stroke.length) dab(stroke.at(-1), point); else dab(point, point);
  stroke.push(point); last = { x, y, w, time: event.timeStamp };
}
canvas.onpointerdown = (event) => { if (stroke) return; canvas.setPointerCapture(event.pointerId); stroke = []; last = undefined; stroke.id = event.pointerId; add(event); };
canvas.onpointermove = (event) => { if (stroke?.id === event.pointerId) { const all = event.getCoalescedEvents?.() ?? []; for (const one of all.length ? all : [event]) add(one); } };
canvas.onpointerup = canvas.onpointercancel = (event) => {
  if (stroke?.id !== event.pointerId) return;
  (drawings[char] ??= []).push(tidy([...stroke])); stroke = undefined; paint(); renew();
};

$('undo').onclick = () => { drawings[char]?.pop(); paint(); renew(); };
$('wipe').onclick = () => { delete drawings[char]; paint(); renew(); };
$('next').onclick = () => { const list = [...SETS[set]]; choose(list[(list.indexOf(char) + 1) % list.length]); };
$('name').onchange = renew;
$('sample').onclick = () => { drawings = mihon(); open(set); };
$('clean').onclick = () => { drawings = {}; open(set); };
$('save').onclick = () => {
  const url = URL.createObjectURL(new Blob([font], { type: 'font/ttf' }));
  Object.assign(document.createElement('a'), { href: url, download: `${$('name').value.replace(/[\\/:*?"<>|]/g, '') || 'slopji'}.ttf` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
group($('sets'), Object.keys(SETS), set, open);
group($('pens'), ['筆', 'ペン'], brush, (name) => { brush = name; });
open(set);
