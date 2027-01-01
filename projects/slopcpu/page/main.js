const $ = (id) => document.getElementById(id);
const net = JSON.parse($('netlist').textContent), texts = JSON.parse($('texts').textContent);
const cpu = machine(net);
const TITLES = { keijiban: '電光掲示板', tama: 'はねる玉', yoke: 'スロップよけ', sosuu: '素数' };
const PLACES = [['shelf', '棚', '#ffd23f'], ['alu', '計算', '#ff7b54'], ['cpu', 'つなぐところ', '#8fc7e8'], ['counter', '番地', '#9be37a'], ['reader', '読み解き', '#e59bff']];
const KINDS = ['反対（NOT）', '両方（AND）', 'どちらか（OR）', '違えば（XOR）', '両方でなければ（NAND）', 'どちらもなければ（NOR）', '同じなら（XNOR）', '切りかえ（MUX）', '片方だけ（ANDNOT）', '片方がなければ（ORNOT）'];
let made, running = true, owed = 0, last = 0, held = 0, chosen = -1;

// 部品の並べ方。覚えておくところは四角、ほかは丸
const parts = net.places.map((place, i) => ({ place, wire: i < net.memory.length ? net.memory[i][1] : net.gates[i - net.memory.length][4], gate: net.gates[i - net.memory.length] }));
const maker = new Map(parts.map((part, i) => [part.wire, i]));
const glow = new Float32Array(parts.length), lights = new Float32Array(256);
const chip = $('chip'), pen = chip.getContext('2d'), screen = $('screen').getContext('2d');
let size = 0, spots = [], labels = [];
function arrange() {
  const width = chip.clientWidth, dots = devicePixelRatio || 1;
  if (!width || width === size) return;
  size = width;
  const step = Math.max(10.5, Math.min(15, width / 42)), across = Math.floor((width - 16) / step);
  let y = 8;
  spots = []; labels = [];
  for (const [place, name, color] of PLACES) {
    const mine = parts.map((part, i) => [part, i]).filter(([part]) => part.place === place);
    labels.push({ name, color, y: y + 14 });
    y += 22;
    for (const [k, [, i]] of mine.entries()) spots[i] = { x: 8 + step * (k % across + 0.5), y: y + step * (Math.floor(k / across) + 0.5), r: step * 0.36, color };
    y += Math.ceil(mine.length / across) * step + 8;
  }
  chip.width = width * dots; chip.height = y * dots; chip.style.height = `${y}px`;
  pen.setTransform(dots, 0, 0, dots, 0, 0);
}
function draw() {
  arrange();
  pen.fillStyle = '#11151f'; pen.fillRect(0, 0, chip.width, chip.height);
  pen.font = '700 14px "BIZ UDPGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
  for (const { name, color, y } of labels) { pen.fillStyle = color; pen.fillText(name, 8, y); }
  for (const [i, { x, y, r, color }] of spots.entries()) {
    pen.globalAlpha = 0.16 + 0.84 * glow[i]; pen.fillStyle = color;
    if (parts[i].gate) { pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill(); } else pen.fillRect(x - r, y - r, r * 2, r * 2);
  }
  pen.globalAlpha = 1;
  if (chosen >= 0) {
    const { x, y, r } = spots[chosen];
    pen.strokeStyle = '#fff'; pen.lineWidth = 2;
    for (const from of sources(chosen)) { const one = maker.get(from); if (one === undefined) continue; pen.beginPath(); pen.moveTo(x, y); pen.lineTo(spots[one].x, spots[one].y); pen.stroke(); pen.beginPath(); pen.arc(spots[one].x, spots[one].y, r + 2, 0, 7); pen.stroke(); }
    pen.lineWidth = 3; pen.beginPath(); pen.arc(x, y, r + 4, 0, 7); pen.stroke();
  }
  screen.fillStyle = '#11151f'; screen.fillRect(0, 0, 480, 480);
  for (let i = 0; i < 256; i++) { screen.fillStyle = `rgb(${48 + 207 * lights[i]} ${44 + 120 * lights[i]} ${52 + 10 * lights[i]})`; screen.beginPath(); screen.arc(i % 16 * 30 + 15, Math.floor(i / 16) * 30 + 15, 12, 0, 7); screen.fill(); }
}
const sources = (i) => { const { gate } = parts[i]; if (!gate) return [net.memory[i][0]]; const [kind, a, b, s] = gate; return kind === 0 ? [a] : kind === 7 ? [a, b, s] : [a, b]; };
const shelves = [...'甲乙丙丁戊己庚辛'].map((name) => { const one = document.createElement('li'), value = document.createElement('span'), title = document.createElement('b'); title.textContent = name; one.append(title, value); $('shelves').append(one); return value; });
function tell() {
  $('lamp').textContent = cpu.see('lamp');
  for (const [i, value] of cpu.shelves().entries()) shelves[i].textContent = value;
  const pc = cpu.see('pc');
  $('now').textContent = cpu.see('stopped') ? `あきらめました（${cpu.beats.toLocaleString('ja-JP')} 拍）` : `${pc} 番: ${explain(cpu.rom[pc])}`;
  if (chosen >= 0) { const { gate, wire } = parts[chosen], given = sources(chosen).map((one) => cpu.level[one]); $('part').textContent = `${gate ? KINDS[gate[0]] : '覚えておくところ'}: ${given.join(' と ')} が来て、${cpu.level[wire]} を${gate ? '出す' : '持っている'}`; } else $('part').textContent = `部品 ${parts.length} 個。押すと、どこから来たか見える`;
}
/** 光の残り方。速いときは、1 コマのあいだに光ったものを全部見せる */
const shine = (fade) => {
  for (const [i, { wire }] of parts.entries()) glow[i] = Math.max(glow[i] * fade, cpu.level[wire]);
  for (let i = 0; i < 256; i++) lights[i] = Math.max(lights[i] * fade, cpu.ram[224 + (i >> 3)] >> (7 - i % 8) & 1);
};
const beat = () => { cpu.buttons = held; cpu.look(); if (!cpu.see('stopped')) cpu.beat(); };
const pace = () => Math.round(2 ** (Number($('speed').value) / 100 * 15.6));
const showPace = () => { const now = pace(); $('pace').textContent = `1 秒に ${now.toLocaleString('ja-JP')} 拍`; $('speed').setAttribute('aria-valuetext', $('pace').textContent); };
function tick(now) {
  requestAnimationFrame(tick);
  const passed = Math.min(0.1, (now - last) / 1000 || 0);
  last = now;
  if (running) owed += passed * pace();
  const many = Math.floor(owed), began = performance.now();
  owed -= many;
  for (let i = 0; i < many; i++) {
    beat();
    if (i % 64 === 63) { shine(1); if (performance.now() - began > 14) break; }
  }
  shine(many ? 0.72 : 0.9);
  draw(); tell();
}
function load(text) {
  try { made = assemble(text); } catch (error) { if (!(error instanceof Mistake)) throw error; $('said').textContent = `${error.line} 行目: ${error.message}`; return; }
  cpu.load(made); owed = 0; glow.fill(0); lights.fill(0); play(true);
  $('said').textContent = `${made.rom.length} 命令です。`;
}
const play = (on) => { running = on; $('go').textContent = on ? '止める' : '動かす'; };

const SPEED = { keijiban: 78, tama: 62, yoke: 58, sosuu: 84 };
const picks = Object.entries(TITLES).map(([name, title]) => {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: title });
  one.addEventListener('click', () => { for (const each of picks) each.setAttribute('aria-pressed', String(each === one)); $('source').value = texts[name]; $('speed').value = SPEED[name]; showPace(); load(texts[name]); });
  return one;
});
$('programs').append(...picks);
$('go').addEventListener('click', () => play(!running));
$('step').addEventListener('click', () => { play(false); beat(); });
$('reset').addEventListener('click', () => { cpu.load(made); play(true); });
$('load').addEventListener('click', () => load($('source').value));
$('speed').addEventListener('input', showPace);
for (const pad of document.querySelectorAll('.pad')) {
  const bit = Number(pad.dataset.key);
  pad.addEventListener('pointerdown', (event) => { pad.setPointerCapture(event.pointerId); held |= bit; });
  for (const name of ['pointerup', 'pointercancel']) pad.addEventListener(name, () => { held &= ~bit; });
}
const KEYS = { ArrowLeft: 1, ArrowRight: 2 };
for (const name of ['keydown', 'keyup']) addEventListener(name, (event) => { const bit = KEYS[event.key]; if (!bit || event.target.matches('textarea, input, #chip')) return; event.preventDefault(); held = name === 'keydown' ? held | bit : held & ~bit; });
chip.addEventListener('pointerdown', ({ offsetX, offsetY }) => { let near = 18 ** 2; const before = chosen; chosen = -1; for (const [i, { x, y }] of spots.entries()) { const far = (x - offsetX) ** 2 + (y - offsetY) ** 2; if (far < near) { near = far; chosen = i; } } if (chosen === before) chosen = -1; });
chip.addEventListener('keydown', (event) => { const way = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[event.key]; if (!way) return; event.preventDefault(); chosen = (chosen + way + parts.length) % parts.length; });
picks[0].click();
requestAnimationFrame(tick);
