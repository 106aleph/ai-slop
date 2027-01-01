// 編みもの機の画面。模様は Lua が決めて、ここは編み目を描く
import { check, knit } from '../machine.js';

const $ = (id) => document.getElementById(id);
const files = JSON.parse($('files').textContent); const names = Object.keys(files);
const cloth = $('cloth'); const pen = cloth.getContext('2d'); const calm = matchMedia('(prefers-reduced-motion: reduce)');
const WIDE = 15; const TALL = 11; const TOP = 30;
const MARKS = ['', '●', '×', '△', '□', '◆', '／', '☆'];
let now = names[0]; let made; let rows = 0; let frame; let needle = 0; let sewn = new Map(); let edits = {}; let sprites;
try { edits = JSON.parse(localStorage.getItem('slopami')) ?? {}; } catch { /* 覚えられない設定でも、編める */ }

const shade = (color, rate) => `rgb(${[1, 3, 5].map((k) => { const v = parseInt(color.slice(k, k + 2), 16); return Math.round(rate < 0 ? v * (1 + rate) : v + (255 - v) * rate); }).join(' ')})`;
// 1 目の絵。表目は 2 本の糸が V に見え、裏目は横のこぶに見える
function stitch(color, back) {
  const one = Object.assign(document.createElement('canvas'), { width: WIDE * 2, height: (TALL + 8) * 2 }); const p = one.getContext('2d'); p.scale(2, 2); p.lineCap = 'round';
  const thread = (path, wide) => { for (const [c, w, dy] of [[shade(color, -0.45), wide + 1.4, 0.5], [color, wide, 0], [shade(color, 0.28), wide * 0.3, -wide * 0.2]]) { p.strokeStyle = c; p.lineWidth = w; p.save(); p.translate(0, dy); p.stroke(path); p.restore(); } };
  if (back) { p.fillStyle = shade(color, -0.45); p.fillRect(0, 4, WIDE, TALL + 1); thread(new Path2D(`M-1 12Q${WIDE / 2} 1 ${WIDE + 1} 12`), 5); } else {
    p.fillStyle = shade(color, -0.45); p.fillRect(0, 4, WIDE, TALL);
    thread(new Path2D(`M2.4 3.5Q3 10 ${WIDE / 2 - 1.4} 16`), 4.6); thread(new Path2D(`M${WIDE - 2.4} 3.5Q${WIDE - 3} 10 ${WIDE / 2 + 1.4} 16`), 4.6);
  }
  return one;
}
const height = () => TOP + made.dan * TALL + 8;
function row(y) {
  const top = TOP + (made.dan - 1 - y) * TALL;
  for (let x = 0; x < made.haba; x++) { const k = y * made.haba + x; pen.drawImage(sprites[sewn.get(k) ?? made.yarn[k]][sewn.has(k) ? 0 : made.ura[k]], x * WIDE, top - 4, WIDE, TALL + 8); }
}
function draw() {
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = '#efe8d8'; pen.fillRect(0, 0, cloth.width, cloth.height);
  // 上の段が、下の段にかぶさる
  for (let y = 0; y < rows; y++) row(y);
  if (rows < made.dan) {
    // 編んでいるところに、棒針が 2 本ささっている
    const top = TOP + (made.dan - rows) * TALL; const wide = cloth.width; pen.lineCap = 'round';
    for (const [x0, y0, x1, y1] of [[-20, top + 3, wide * needle + 30, top - 5], [wide * needle - 24, top + 6, wide + 20, top - 26]]) { pen.strokeStyle = '#5d3d1c'; pen.lineWidth = 11; pen.beginPath(); pen.moveTo(x0, y0); pen.lineTo(x1, y1); pen.stroke(); pen.strokeStyle = '#d8a866'; pen.lineWidth = 7; pen.stroke(); }
  }
}
function start() {
  cancelAnimationFrame(frame); cloth.width = made.haba * WIDE; cloth.height = height(); rows = calm.matches ? made.dan : 0; let old; let owed = 0; const speed = made.dan / 5;
  const tick = (time) => { owed += Math.min(0.1, (time - (old ?? time)) / 1000) * speed; old = time; rows = Math.min(made.dan, Math.floor(owed)); const part = owed % 2; needle = 0.1 + 0.8 * (part < 1 ? part : 2 - part); draw(); if (rows < made.dan) frame = requestAnimationFrame(tick); };
  draw(); if (rows < made.dan) frame = requestAnimationFrame(tick);
}

const say = (text, bad = false) => { $('said').textContent = text; $('said').classList.toggle('bad', bad); };
let needleYarn = -1;
function work(note = '') {
  sewn = new Map(); needleYarn = -1;
  try { made = knit($('code').value); } catch (error) { say(`${error.line ? `${error.line} 行め: ` : ''}${error.message}`, true); return; }
  sprites = made.iro.map((color) => [stitch(color, false), stitch(color, true)]);
  const { yarns, longest, wide, tall } = check(made);
  const grams = yarns.reduce((sum, one) => sum + one.grams, 0);
  $('size').textContent = `幅 ${Math.round(wide)} cm、長さ ${Math.round(tall)} cm。${(made.haba * made.dan).toLocaleString('ja-JP')} 目で、毛糸は ${Math.max(1, Math.round(grams))} g`;
  say(note || (longest.long > 7 ? `${longest.row} 段めで、裏の糸が ${longest.long} 目わたっています。指が引っかかります。` : ''));
  $('yarns').replaceChildren(...yarns.map((one, k) => {
    const pair = Object.assign(document.createElement('span'), { className: 'yarn' });
    const ball = Object.assign(document.createElement('button'), { type: 'button', textContent: `${one.grams < 1 ? one.grams.toFixed(1) : Math.round(one.grams)} g`, ariaLabel: `${k + 1} 番めの毛糸で刺しゅうする` }); ball.style.setProperty('--c', one.color); ball.setAttribute('aria-pressed', 'false');
    ball.onclick = () => { needleYarn = needleYarn === k ? -1 : k; [...$('yarns').children].forEach((other, i) => other.firstChild.setAttribute('aria-pressed', String(i === needleYarn))); };
    const color = Object.assign(document.createElement('input'), { type: 'color', value: one.color, ariaLabel: `${k + 1} 番めの毛糸の色` });
    // 色を変えると、文の中の iro も書きかわる
    color.onchange = () => { let n = -1; $('code').value = $('code').value.replace(/^iro\s*=\s*\{[^}]*\}/m, (list) => list.replace(/#[0-9a-f]{6}/gi, (old) => { n++; return n === k ? color.value : old; })); keep(); work(); };
    pair.append(ball, color); return pair;
  }));
  start();
}
function sew(event) {
  if (needleYarn < 0 || rows < made.dan || (event.type === 'pointermove' && !event.buttons)) return;
  const at = cloth.getBoundingClientRect(); const x = Math.floor((event.clientX - at.left) / at.width * made.haba); const y = made.dan - 1 - Math.floor(((event.clientY - at.top) / at.height * cloth.height - TOP) / TALL);
  if (x < 0 || x >= made.haba || y < 0 || y >= made.dan) return; sewn.set(y * made.haba + x, needleYarn); draw();
}
cloth.onpointerdown = cloth.onpointermove = sew;
// 毛糸を持っていないときは、画面を動かせるようにする
cloth.addEventListener('touchmove', (event) => { if (needleYarn >= 0) event.preventDefault(); }, { passive: false });

function chart() {
  const { haba, dan, iro, yarn, ura } = made; const S = 14; const left = 34; const wide = left * 2 + haba * S; const body = []; const safe = (c) => parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.59 + parseInt(c.slice(5, 7), 16) * 0.11 > 140 ? '#1b2230' : '#ffffff';
  for (let y = 0; y < dan; y++) for (let x = 0; x < haba; x++) {
    const k = y * haba + x; const c = sewn.get(k) ?? yarn[k]; const [px, py] = [left + x * S, 20 + (dan - 1 - y) * S];
    body.push(`<rect x="${px}" y="${py}" width="${S}" height="${S}" fill="${iro[c]}"/>`); const mark = ura[k] && !sewn.has(k) ? '－' : MARKS[c]; if (mark) body.push(`<text x="${px + S / 2}" y="${py + S - 3.5}" fill="${safe(iro[c])}">${mark}</text>`);
  }
  for (let x = 0; x <= haba; x++) body.push(`<path d="M${left + x * S} 20v${dan * S}" stroke-width="${(haba - x) % 10 ? 0.4 : 1.6}"/>`); for (let y = 0; y <= dan; y++) body.push(`<path d="M${left} ${20 + y * S}h${haba * S}" stroke-width="${(dan - y) % 10 ? 0.4 : 1.6}"/>`);
  // 段は下から、目は右から数える
  for (let y = 10; y <= dan; y += 10) body.push(`<text x="${left + haba * S + 16}" y="${20 + (dan - y + 1) * S - 3}">${y}</text>`); for (let x = 10; x <= haba; x += 10) body.push(`<text x="${left + (haba - x) * S + S / 2}" y="${20 + dan * S + 14}">${x}</text>`);
  const { yarns } = check(made); yarns.forEach((one, k) => body.push(`<rect x="${left + k * 90}" y="${dan * S + 48}" width="18" height="18" fill="${one.color}" stroke-width="1"/><text x="${left + k * 90 + 9}" y="${dan * S + 61}" fill="${safe(one.color)}">${MARKS[k]}</text><text x="${left + k * 90 + 50}" y="${dan * S + 61}">${one.grams.toFixed(1)} g</text>`));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} ${dan * S + 84}" width="${wide}" height="${dan * S + 84}" font-family="sans-serif" font-size="10" text-anchor="middle" stroke="none"><rect width="100%" height="100%" fill="#fff"/><g fill="#1b2230"><style>path{stroke:#1b2230;fill:none}rect[stroke-width]{stroke:#1b2230}</style>${body.join('')}</g></svg>`;
}
function save(name, text) { const link = document.createElement('a'); link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`; link.download = name; link.click(); }

function keep() { if ($('code').value === files[now]) delete edits[now]; else edits[now] = $('code').value; try { localStorage.setItem('slopami', JSON.stringify(edits)); } catch { /* 覚えられない */ } }
function open(name) { now = name; $('code').value = edits[name] ?? files[name]; $('code').scrollTop = 0; work(); }
$('code').oninput = keep;
$('code').onkeydown = (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('run').click(); } };
$('run').onclick = () => work(); $('again').onclick = () => { if (made) start(); };
$('undo').onclick = () => { sewn.clear(); if (made) draw(); };
$('back').onclick = () => { $('code').value = files[now]; keep(); work('元に戻しました。'); };
$('save').onclick = () => { if (made) save(`${now}の編み図.svg`, chart()); };
$('works').replaceChildren(...names.map((name) => {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name }); one.setAttribute('aria-pressed', String(name === now));
  one.onclick = () => { for (const other of $('works').children) other.setAttribute('aria-pressed', String(other === one)); open(name); }; return one;
}));
open(now);
