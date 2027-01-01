// 温室の画面。花の形も、遺伝も、注文も garden.sql にあり、ここは SELECT した結果を描くだけ
import open from 'sql.js';

const $ = (id) => document.getElementById(id);
const SAMPLES = {
  全部を八重に: "UPDATE gene SET a = 1, b = 1\nWHERE name = '重ね' AND pot > 0;", 花びらを21枚に: "UPDATE gene SET a = 21, b = 21\nWHERE name = '花びら' AND pot > 0;", かくれた八重をさがす: "SELECT pot, a, b FROM gene\nWHERE name = '重ね' AND a <> b;",
  枝を増やす: "INSERT INTO way\n  SELECT step, -side, need FROM way;", 花のならぶ表: 'SELECT pot, group_concat(word, \'、\') AS 花\nFROM trait WHERE pot > 0 GROUP BY pot;', 育ちかたを見る: "SELECT sql FROM sqlite_schema\nWHERE name = 'stem';",
};
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let db; let picked = []; let pots = []; let timer = 0; const art = new Map();

async function start() {
  const packed = Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0));
  const wasmBinary = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const sql = await open({ wasmBinary, useOldExtensionFunctions: false }); db = new sql.Database(); db.run($('garden').textContent); begin();
}
const rows = (sql) => { const result = db.exec(sql)[0]; return result ? result.values.map((row) => Object.fromEntries(result.columns.map((name, k) => [name, row[k]]))) : []; };
function begin() { db.run('INSERT INTO new_garden VALUES (?)', [Math.floor(Math.random() * 1e9) + 1]); picked = []; look(); }

// 表を読み直して、描き直す
function look() {
  art.clear(); for (const part of rows('SELECT * FROM part ORDER BY pot, z')) { if (!art.has(part.pot)) art.set(part.pot, []); art.get(part.pot).push(part); }
  show();
}
function show() {
  const wish = rows('SELECT kind, word FROM wish ORDER BY kind'); const words = new Map(); for (const { pot, kind, word } of rows('SELECT * FROM trait')) { if (!words.has(pot)) words.set(pot, new Map()); words.get(pot).set(kind, word); }
  const plants = new Map(rows('SELECT pot, age FROM plant').map(({ pot, age }) => [pot, age])); const fits = new Set(rows('SELECT pot FROM fits').map(({ pot }) => pot)); picked = picked.filter((pot) => plants.get(pot) >= 1); const has = (pot, { kind, word }) => words.get(pot)?.get(kind) === word;
  const focus = pots.findIndex((one) => one === document.activeElement);
  pots = Array.from({ length: 12 }, (_, k) => {
    const pot = k + 1; const live = plants.has(pot); const one = document.createElement(live ? 'button' : 'span'); const canvas = document.createElement('canvas'); one.append(canvas); if (!live) return one;
    one.type = 'button'; one.setAttribute('aria-pressed', String(picked.includes(pot))); one.setAttribute('aria-label', plants.get(pot) < 1 ? `${pot} 番、育っている` : `${pot} 番、${[...(words.get(pot)?.values() ?? [])].join('、')}`); one.classList.toggle('fits', fits.has(pot));
    if (plants.get(pot) >= 1) { const marks = document.createElement('small'); marks.append(...wish.map((w) => { const dot = document.createElement('i'); dot.classList.toggle('ok', has(pot, w)); return dot; })); one.append(marks); }
    one.onclick = () => { if (plants.get(pot) < 1) return; picked = picked.includes(pot) ? picked.filter((other) => other !== pot) : [...picked, pot].slice(-2); show(); }; return one;
  });
  $('shelf').replaceChildren(...pots); if (focus >= 0) pots[focus].focus({ preventScroll: true }); for (let k = 0; k < 12; k++) paint(pots[k].firstChild, art.get(k + 1) ?? []);
  paint($('photo'), art.get(0) ?? []); $('photo').setAttribute('aria-label', `注文の見本。${wish.map(({ word }) => word).join('、')}`);
  const [{ sent, name }] = rows('SELECT sent, (SELECT name FROM occasion WHERE id = 1 + sent % (SELECT count(*) FROM occasion)) AS name FROM shop'); $('occasion').textContent = name;
  const chosen = picked.at(-1); $('wish').replaceChildren(...wish.map((w) => { const one = document.createElement('li'); one.textContent = w.word; one.classList.toggle('ok', has(chosen, w)); return one; }));
  $('sent').setAttribute('aria-label', `届けた花、${sent} 本`); $('sent').replaceChildren(...Array.from({ length: Math.min(60, sent) }, (_, k) => { const one = document.createElement('i'); one.innerHTML = `<svg viewBox="-10 -10 20 20" aria-hidden="true">${[0, 72, 144, 216, 288].map((a) => `<ellipse cy="-5" rx="3.4" ry="4.6" transform="rotate(${a})" fill="${['#d8453c', '#3c6fd8', '#d99a1c', '#9a4bb5', '#2f8f4a'][k % 5]}"/>`).join('')}<circle r="2.4" fill="#ffe08a"/></svg>`; return one; }));
  const room = [...plants.keys()].filter((pot) => pot > 0).length < 12; $('deliver').disabled = !fits.size; $('marry').disabled = picked.length < 2 || !room; $('seed').disabled = !room; $('pull').disabled = !picked.length;
  $('deliver').onclick = () => order('INSERT INTO deliver VALUES (?)', [fits.has(chosen) ? chosen : [...fits][0]]);
  if ([...plants.values()].some((age) => age < 1)) timer ||= requestAnimationFrame(shine);
}
// 日を当てる。つぼみのある鉢だけ、読み直す
let last = 0;
function shine(now) {
  const step = still ? 1 : Math.min(0.05, (now - (last || now)) / 2600); last = now; const young = rows('SELECT pot FROM plant WHERE age < 1').map(({ pot }) => pot);
  db.run('INSERT INTO sunshine VALUES (?)', [step]); timer = 0;
  for (const pot of young) { art.set(pot, rows(`SELECT * FROM part WHERE pot = ${pot} ORDER BY z`)); if (pot) paint(pots[pot - 1].firstChild, art.get(pot)); }
  if (rows('SELECT 1 FROM plant WHERE age < 1').length) timer = requestAnimationFrame(shine); else last = 0;
  if (young.length !== rows('SELECT 1 FROM plant WHERE age < 1').length) show();
}
function order(sql, values) { try { db.run(sql, values); look(); } catch (error) { complain(error); } }

// 1 鉢ぶん。庭の長さで、横 80、高さ 100
const ink = '#1b2230';
function paint(canvas, parts) {
  const dots = Math.min(2, devicePixelRatio || 1); const wide = canvas.clientWidth; const tall = canvas.clientHeight; if (!wide) return; canvas.width = wide * dots; canvas.height = tall * dots; const pen = canvas.getContext('2d'); const zoom = canvas.width / 92; pen.setTransform(zoom, 0, 0, zoom, canvas.width / 2, canvas.height - 22 * zoom); pen.lineJoin = pen.lineCap = 'round';
  const outline = (width) => { pen.strokeStyle = ink; pen.lineWidth = width; pen.stroke(); };
  for (const edge of [true, false]) for (const p of parts) if (p.kind === 'くき') { pen.strokeStyle = edge ? ink : p.color; pen.lineWidth = p.wide + (edge ? 1.5 : 0); pen.beginPath(); pen.moveTo(p.x, -p.y); pen.lineTo(p.x + Math.sin(p.angle) * p.long, -p.y - Math.cos(p.angle) * p.long); pen.stroke(); }
  for (const p of parts) {
    if (p.kind === 'くき' || p.long <= 0) continue; pen.save(); pen.translate(p.x, -p.y); pen.rotate(p.angle); pen.fillStyle = p.color; pen.beginPath();
    if (p.kind === '葉') { pen.moveTo(0, 0); pen.quadraticCurveTo(p.wide * 1.3, -p.long * 0.5, 0, -p.long); pen.quadraticCurveTo(-p.wide * 1.3, -p.long * 0.5, 0, 0); pen.fill(); outline(0.8); pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(0, -p.long * 0.75); outline(0.4); }
    if (p.kind === 'しべ') { pen.arc(0, 0, p.long, 0, 7); pen.fill(); outline(0.8); }
    if (p.kind === '花びら') {
      const w = p.long * p.wide; const blunt = Math.max(0, Math.min(1, (p.wide - 0.2) * 2.4)); pen.moveTo(0, 0); pen.bezierCurveTo(w * 0.9, -p.long * 0.2, w * 1.15, -p.long * (0.62 + blunt * 0.4), 0, -p.long); pen.bezierCurveTo(-w * 1.15, -p.long * (0.62 + blunt * 0.4), -w * 0.9, -p.long * 0.2, 0, 0); pen.fill();
      pen.save(); pen.clip(); const dark = `color-mix(in srgb, ${p.color} 55%, #40103a)`; if (p.mark === 1) { pen.strokeStyle = dark; pen.lineWidth = w * 0.22; for (const s of [-0.34, 0, 0.34]) { pen.beginPath(); pen.moveTo(0, 0); pen.quadraticCurveTo(w * s, -p.long * 0.4, w * s, -p.long * 0.8); pen.stroke(); } } if (p.mark === 3) { pen.fillStyle = dark; pen.beginPath(); pen.arc(0, 0, p.long * 0.5, 0, 7); pen.fill(); } pen.restore();
      if (p.mark === 2) { pen.save(); pen.clip(); pen.strokeStyle = p.color === '#fcf8f0' ? '#e46a8c' : '#fffdf6'; pen.lineWidth = p.long * 0.2; pen.stroke(); pen.restore(); } outline(0.8);
    }
    pen.restore();
  }
  pen.fillStyle = '#c96f43'; pen.beginPath(); pen.moveTo(-13, 1); pen.lineTo(13, 1); pen.lineTo(9.5, 16); pen.lineTo(-9.5, 16); pen.closePath(); pen.fill(); outline(1); pen.fillStyle = '#dd8456'; pen.beginPath(); pen.rect(-15, -3, 30, 5.5); pen.fill(); outline(1);
}
$('marry').onclick = () => order('INSERT INTO marry VALUES (?, ?)', picked);
$('seed').onclick = () => order('INSERT INTO seed VALUES (NULL)');
$('pull').onclick = () => { for (const pot of picked) db.run('INSERT INTO pull VALUES (?)', [pot]); look(); };

function complain(error) { $('answer').replaceChildren(Object.assign(document.createElement('p'), { className: 'bad', textContent: error.message })); }
$('form').onsubmit = (event) => {
  event.preventDefault(); if (!db) return;
  try {
    const result = db.exec($('query').value).at(-1); const box = $('answer');
    if (!result) box.replaceChildren(Object.assign(document.createElement('p'), { textContent: /^\s*(--.*\n\s*)*(SELECT|WITH|VALUES|PRAGMA)/i.test($('query').value) ? '0 行です。' : `${db.getRowsModified()} 行、変えました。` }));
    else { const table = document.createElement('table'); const head = table.insertRow(); for (const name of result.columns) head.append(Object.assign(document.createElement('th'), { textContent: name })); for (const row of result.values.slice(0, 300)) { const line = table.insertRow(); for (const value of row) line.insertCell().textContent = value ?? 'NULL'; } box.replaceChildren(table); }
    look();
  } catch (error) { complain(error); }
};
$('query').onkeydown = (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('form').requestSubmit(); } };
$('samples').replaceChildren(...Object.entries(SAMPLES).map(([name, sql]) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name }); one.onclick = () => { $('query').value = sql; $('form').requestSubmit(); }; return one; }));
$('query').value = SAMPLES.花のならぶ表;
// SQL で表をこわしたら、初めから作り直す
$('again').onclick = () => { try { begin(); } catch { location.reload(); } $('answer').replaceChildren(); };
new ResizeObserver(() => { if (db && pots.length) for (const [k, one] of [...pots, $('photo').parentNode].entries()) paint(one.querySelector('canvas'), art.get(k < 12 ? k + 1 : 0) ?? []); }).observe($('shelf'));
start().catch((error) => { document.querySelector('details').open = true; complain(error); });
