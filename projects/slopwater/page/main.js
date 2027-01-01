const $ = (id) => document.getElementById(id);
const canvas = $('water');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// 細長い画面では、縦長の水そうにする
const tall = innerWidth < 560;
document.body.classList.toggle('tall', tall);
[canvas.width, canvas.height] = tall ? [640, 800] : [1120, 630];

/** インクが吸う光。赤、緑、青の順 */
const INKS = [['赤', '#d9363e', [0.25, 2.1, 1.7]], ['青', '#1f5fd1', [2.4, 1.1, 0.15]], ['黄', '#f2b705', [0.05, 0.4, 2.6]], ['緑', '#2d9d5f', [2.0, 0.35, 1.3]], ['墨', '#1b2230', [2.2, 2.1, 1.9]]];
const water = pour(canvas, JSON.parse($('sources').textContent), tall ? 200 : 160);
if (!water) { $('said').textContent = 'この画面では、水が出ません（WebGL 2 が使えません）。'; for (const one of document.querySelectorAll('button, input, select')) one.disabled = true; }
else start();

function start() {
  let scene = 'ink', tool = 0, paused = false, last = 0, touched = false, used = 0, frame = 0;
  const choices = [...INKS.map(([name, color], i) => ({ name, color, tool: i })), { name: '岩', tool: 'rock' }, { name: 'けしゴム', tool: 'wipe' }];
  const buttons = choices.map((one) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: one.color ? '' : 'tool', textContent: one.color ? '' : one.name });
    button.setAttribute('role', 'radio'); button.setAttribute('aria-label', one.name); button.style.setProperty('--c', one.color ?? '');
    button.addEventListener('click', () => pick(one.tool));
    button.addEventListener('keydown', (event) => { const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]; if (!step) return; event.preventDefault(); const next = (choices.indexOf(one) + step + choices.length) % choices.length; pick(choices[next].tool); buttons[next].focus(); });
    return button;
  });
  $('inks').append(...buttons);
  const pick = (next) => { tool = next; for (const [i, button] of buttons.entries()) { const on = choices[i].tool === tool; button.setAttribute('aria-checked', String(on)); button.tabIndex = on ? 0 : -1; } };
  pick(0);

  const spot = ({ clientX, clientY }) => { const box = canvas.getBoundingClientRect(); return [(clientX - box.left) / box.width, 1 - (clientY - box.top) / box.height]; };
  const fingers = new Map();
  /** 前の場所から今の場所まで、なぞる。speed は 1 秒に何マスか */
  const draw = (a, b, seconds, kind) => {
    if (kind === 'rock' || kind === 'wipe') { water.stone(a, b, kind === 'rock' ? 1 : 0); return; }
    const pace = [0, 1].map((i) => Math.max(-500, Math.min(500, (b[i] - a[i]) * water.small[i] / seconds)));
    water.stir(a, b, pace.map((one) => one * 0.5));
    water.drip(a, b, INKS[kind][2].map((one) => one * (scene === 'river' ? 0.5 : 0.3)), 0, 0.028);
  };
  canvas.addEventListener('pointerdown', (event) => { canvas.setPointerCapture(event.pointerId); touched = true; const at = spot(event); fingers.set(event.pointerId, { at, time: event.timeStamp }); draw(at, at, 1, tool); });
  canvas.addEventListener('pointermove', (event) => {
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    const at = spot(event), seconds = Math.max(0.008, (event.timeStamp - finger.time) / 1000);
    draw(finger.at, at, seconds, tool);
    Object.assign(finger, { at, time: event.timeStamp });
  });
  for (const name of ['pointerup', 'pointercancel']) canvas.addEventListener(name, (event) => fingers.delete(event.pointerId));
  // キーボードでは、真ん中から見えない指を動かす
  let hand = [0.5, 0.5];
  canvas.addEventListener('keydown', (event) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!way) return;
    event.preventDefault(); touched = true;
    const next = hand.map((one, i) => Math.max(0.04, Math.min(0.96, one + way[i] * 0.05)));
    draw(hand, next, 0.05, tool); hand = next;
  });

  /** 言葉を絵にする。水そうの幅に合わせる */
  const write = (text, part = 0.8, y = 0.5) => {
    const paper = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }), pen = paper.getContext('2d');
    const font = (size) => { pen.font = `900 ${size}px "BIZ UDPGothic", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif`; };
    font(100);
    font(Math.min(paper.height * 0.5, 100 * paper.width * part / pen.measureText(text).width));
    pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText(text, paper.width / 2, paper.height * y);
    return paper;
  };
  const word = () => $('word').value.trim() || '（無言）';
  $('words').addEventListener('submit', (event) => { event.preventDefault(); touched = true; water.stamp(write(word()), INKS[used++ % INKS.length][2].map((one) => one * 0.9)); });
  $('rock').addEventListener('click', () => { touched = true; water.stamp(write(word(), 0.5), null); });

  const SCENES = {
    ink: { river: 0, lift: 0, swirl: 9, fade: 0.975, open() { water.stamp(write('スロップ', 0.84), INKS[1][2].map((one) => one * 0.9)); } },
    river: { river: 130, lift: 0, swirl: 1, fade: 0.96, open() { const r = tall ? 0.05 : 0.07; for (const [x, y] of [[0.3, 0.5], [0.52, 0.73], [0.54, 0.25]]) water.stone([x, y], [x, y], 1, r); } },
    steam: { river: 0, lift: 150, swirl: 16, fade: 0.72, open() { water.stone([0.38, 0.55], [0.62, 0.55], 1, 0.025); } },
  };
  const enter = (name) => {
    scene = name; water.clear();
    const { open, ...rest } = SCENES[name];
    Object.assign(water, rest); open(); age = 0;
    for (const button of document.querySelectorAll('[data-scene]')) button.setAttribute('aria-pressed', String(button.dataset.scene === name));
  };
  let age = 0;
  for (const button of document.querySelectorAll('[data-scene]')) button.addEventListener('click', () => enter(button.dataset.scene));
  $('clear').addEventListener('click', () => enter(scene));
  $('pause').addEventListener('click', () => { paused = !paused; $('pause').textContent = paused ? '動かす' : '止める'; });
  $('save').addEventListener('click', () => canvas.toBlob((blob) => { const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'slopwater.png' }); link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); }));

  const feed = (dt) => {
    age += dt;
    // 川は色の帯が流れ、湯気は下から立つ
    if (scene === 'river') for (let i = 0; i < 7; i++) water.drip([0.005, (i + 0.5) / 7], [0.02, (i + 0.5) / 7], INKS[[0, 2, 1, 3, 1, 2, 0][i]][2].map((one) => one * dt * 2.4), 0, 0.022);
    if (scene === 'steam') { const x = 0.5 + 0.03 * Math.sin(age * 1.7); water.drip([x - 0.06, 0.05], [x + 0.06, 0.05], [1.5, 1.2, 0.8].map((one) => one * dt * 3), dt * 7, 0.04); }
    // だれも触らないうちは、見えない指が、ゆっくりかき混ぜる
    if (scene === 'ink' && !touched && !calm && age > 1) { const turn = (t) => [0.5 + 0.36 * Math.sin(t * 0.9), 0.5 + 0.3 * Math.sin(t * 1.37 + 1)]; draw(turn(age - dt), turn(age), dt, Math.floor(age / 4) % 4); }
  };
  // 絵を描くのが遅い機械では、細かさを 2 回まで半分にする。それでも遅ければ、1 コマごとに休んで、ボタンが押せるようにする
  let slow = 0, lighter = 0, rest = 0;
  const tick = (now) => {
    const gap = now - last, dt = Math.min(1 / 30, gap / 1000 || 1 / 60);
    last = now;
    slow = gap > 60 ? slow + 1 : 0;
    if (slow > 5 && lighter < 2) { slow = 0; lighter++; water.lighten(); water.rounds = [14, 7, 4][lighter]; }
    if (slow > 5) rest = setTimeout(() => { frame = requestAnimationFrame(tick); }, Math.min(300, gap / 2)); else frame = requestAnimationFrame(tick);
    if (!paused) { feed(dt); water.step(dt); }
    water.show(Number($('kind').value));
  };
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); cancelAnimationFrame(frame); clearTimeout(rest); });
  canvas.addEventListener('webglcontextrestored', () => { enter(scene); frame = requestAnimationFrame(tick); });
  enter('ink');
  frame = requestAnimationFrame(tick);
}
