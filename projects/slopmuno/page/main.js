// 人工無能と話す画面。返事を考えるのは、Clojure で書いた muno.cljs
import { brain, imagine, learn_sentence_BANG_ as teach, links, pack, reply_BANG_ as reply, unpack } from '../_build/muno.mjs';

const $ = (id) => document.getElementById(id);
const seeds = JSON.parse($('seeds').textContent); const names = Object.keys(seeds);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let now = names[0]; let talking; let pulse = []; let waiting; let nodes = new Map(); let lines = []; let heat = 0; let frame;

const born = (name) => { const b = brain(); for (const line of seeds[name]) teach(b, line); return b; };
function wake(name) { try { const kept = JSON.parse(localStorage.getItem(`slopmuno/${name}`)); if (kept?.seen?.length) return unpack(kept); } catch { /* 覚えていない */ } return born(name); }
const minds = Object.fromEntries(names.map((name) => [name, wake(name)]));
function keep(name) { try { localStorage.setItem(`slopmuno/${name}`, JSON.stringify(pack(minds[name]))); } catch { /* 覚えられなくても、話はできる */ } }

function show(who, text, why) {
  const item = document.createElement('li'); item.className = who ?? 'me';
  if (who) item.append(Object.assign(document.createElement('small'), { textContent: who }));
  item.append(text); if (why) item.append(Object.assign(document.createElement('small'), { className: 'why', textContent: why }));
  $('log').append(item); while ($('log').children.length > 200) $('log').firstChild.remove(); $('log').scrollTop = $('log').scrollHeight;
}

// 頭の中。よくつながる言葉を、ばねでつないで、ならべる
const canvas = $('mind'); const pen = canvas.getContext('2d'); let wide = 1; let tall = 1;
function grow(path = []) {
  const had = nodes; nodes = new Map(); lines = links(minds[now], 110);
  const add = (word) => { if (!nodes.has(word)) nodes.set(word, had.get(word) ?? { word, x: wide / 2 + (Math.random() - 0.5) * wide * 0.6, y: tall / 2 + (Math.random() - 0.5) * tall * 0.6, u: 0, v: 0, n: 0 }); return nodes.get(word); };
  for (const node of had.values()) node.n = 0;
  lines = [...lines, ...path.slice(1).map((to, k) => ({ from: path[k], to, n: 1 }))].map(({ from, to, n }) => { const [a, b] = [add(from), add(to)]; a.n += n; b.n += n; return { a, b, n }; });
  pulse = path.filter((word) => nodes.has(word)); pulse.at = 0; heat = 1; $('size').textContent = `${minds[now].size} 文`;
  // 動きをへらす設定では、落ちついた図だけを見せる
  if (calm) { for (let k = 0; k < 250; k++) move(); paint(); } else frame ??= requestAnimationFrame(tick);
}
function move() {
  const all = [...nodes.values()];
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) { const [a, b] = [all[i], all[j]]; const dx = a.x - b.x; const dy = (a.y - b.y) * 1.6; const d = Math.max(60, dx * dx + dy * dy); const f = Math.min(3, wide * 2.2 / d); a.u += dx / Math.sqrt(d) * f; a.v += dy / Math.sqrt(d) * f; b.u -= dx / Math.sqrt(d) * f; b.v -= dy / Math.sqrt(d) * f; }
  for (const { a, b } of lines) { const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1; const f = (d - 46) * 0.012; a.u += dx / d * f; a.v += dy / d * f; b.u -= dx / d * f; b.v -= dy / d * f; }
  for (const node of all) {
    node.u += (wide / 2 - node.x) * 0.006; node.v += (tall / 2 - node.y) * 0.009; node.u *= 0.82; node.v *= 0.82; node.x += node.u * heat; node.y += node.v * heat;
    // 頭の形から、はみ出さない
    const [rx, ry] = [wide / 2 - 34, tall / 2 - 24]; const far = Math.hypot((node.x - wide / 2) / rx, (node.y - tall / 2) / ry); if (far > 1) { node.x = wide / 2 + (node.x - wide / 2) / far; node.y = tall / 2 + (node.y - tall / 2) / far; }
  }
  heat = Math.max(0.03, heat * 0.992);
}
function paint() {
  pen.clearRect(0, 0, wide, tall); pen.lineCap = 'round'; pen.strokeStyle = '#c4ccd2';
  for (const { a, b, n } of lines) { pen.lineWidth = Math.min(6, n); pen.beginPath(); pen.moveTo(a.x, a.y); pen.lineTo(b.x, b.y); pen.stroke(); }
  const shown = calm ? pulse.length : Math.min(pulse.length, pulse.at ?? 0);
  pen.strokeStyle = '#e0483e'; pen.lineWidth = 4; pen.beginPath(); for (let k = 0; k < shown; k++) { const node = nodes.get(pulse[k]); if (k) pen.lineTo(node.x, node.y); else pen.moveTo(node.x, node.y); } pen.stroke();
  const lit = new Set(pulse.slice(0, Math.ceil(shown))); pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.lineJoin = 'round';
  for (const on of [false, true]) for (const node of nodes.values()) if (lit.has(node.word) === on) { pen.font = `700 ${Math.min(24, 11 + Math.sqrt(node.n) * 2.2)}px system-ui, sans-serif`; pen.lineWidth = 5; pen.strokeStyle = on ? '#e0483e' : '#fff'; pen.strokeText(node.word, node.x, node.y); pen.fillStyle = on ? '#fff' : '#1b2230'; pen.fillText(node.word, node.x, node.y); }
}
function tick() { frame = undefined; move(); pulse.at += 0.12; paint(); if (heat > 0.04 || pulse.at < pulse.length) frame = requestAnimationFrame(tick); }
new ResizeObserver(() => { const dots = Math.min(2, devicePixelRatio || 1); wide = canvas.clientWidth || 1; tall = canvas.clientHeight || 1; canvas.width = wide * dots; canvas.height = tall * dots; pen.setTransform(dots, 0, 0, dots, 0, 0); grow(pulse); }).observe(canvas);

function answer(name, text) { const back = reply(minds[name], text, Math.random); keep(name); show(name, back.said, back.why); if (name === now) grow(back.path); return back.said; }
function choose(name) { now = name; nodes = new Map(); for (const one of $('people').children) one.setAttribute('aria-pressed', String(one.textContent === name)); grow(); }
function part() { clearTimeout(talking); talking = undefined; $('talk').setAttribute('aria-pressed', 'false'); }

$('form').onsubmit = (event) => {
  event.preventDefault(); const text = $('text').value.trim(); if (!text) return; part(); $('text').value = ''; show(undefined, text);
  clearTimeout(waiting); waiting = setTimeout(() => answer(now, text), 350);
};
$('alone').onclick = () => { part(); const back = imagine(minds[now], '', Math.random); if (back) { show(now, back.said, back.why); grow(back.path); } };
$('forget').onclick = () => { part(); minds[now] = born(now); try { localStorage.removeItem(`slopmuno/${now}`); } catch { /* もともと覚えていない */ } $('log').replaceChildren(); show(now, 'はじめまして。', '決まり文句'); nodes = new Map(); grow(); };
// 無能どうしの会話。おたがいの言ったことを、覚えていく
$('talk').onclick = () => {
  if (talking) { part(); return; }
  $('talk').setAttribute('aria-pressed', 'true'); let who = '部長'; let said = imagine(minds.部長, '', Math.random)?.said ?? '会議'; choose(who); show(who, said, '思いつき');
  const turn = () => { who = who === '部長' ? 'ポチ' : '部長'; choose(who); const back = imagine(minds[who], said, Math.random); if (back) { show(who, back.said, back.why); teach(minds[who], said.replace(/。$/, '')); keep(who); said = back.said; grow(back.path); } talking = setTimeout(turn, 2600); }; talking = setTimeout(turn, 1500);
};
$('people').replaceChildren(...names.map((name) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name }); one.onclick = () => { part(); choose(name); }; return one; }));
choose(now); show(now, '何でも話しかけてください。話した言葉は、覚えます。', '決まり文句');
