const $ = (id) => document.getElementById(id);
const wasm = Uint8Array.from(atob($('wasm').textContent), (one) => one.charCodeAt(0)), layout = JSON.parse($('layout').textContent), texts = JSON.parse($('texts').textContent);
const COLORS = ['#ff7b54', '#ffd23f', '#8fc7e8', '#b7e3ff', '#ff9ec4', '#c9a2ff', '#f6c9a0', '#9be37a'];
const KNOBS = [['tempo', '速さ', 60, 180, 1], ['swing', 'はね', 0, 0.6, 0.01], ['loose', 'いいかげんさ', 0, 1, 0.01], ['kick_tune', '大太鼓の高さ', 30, 90, 1, 48], ['kick_long', '大太鼓の長さ', 0.1, 1.5, 0.01, 0.45], ['snare_long', '小太鼓の長さ', 0.05, 0.6, 0.01, 0.2], ['tom_tune', 'タムの高さ', 60, 300, 1, 120], ['bass_cut', 'ベースの明るさ', 80, 3000, 10, 320], ['room', '部屋の広さ', 0, 1, 0.01, 0.18]];
const NAMES = { yotsuuchi: '四つ打ち', break: 'つんのめる', matsuri: '祭り', kaigi: '長い会議' };
const PITCHES = ['ミ1', 'ファ1', 'ファ#1', 'ソ1', 'ソ#1', 'ラ1', 'ラ#1', 'シ1', 'ド2', 'ド#2', 'レ2', 'レ#2', 'ミ2', 'ファ2', 'ソ2', 'ラ2'];
let song = read(texts.yotsuuchi), bar = 0, playing = false, sound, node, meter, step = -1;

// 音の係。画面が忙しくても、途切れない
const WORKLET = `${$('player').textContent}
registerProcessor('slopdrum', class extends AudioWorkletProcessor {
  constructor({ processorOptions: { wasm, layout } }) {
    super();
    this.player = new Player(wasm, layout, sampleRate); this.told = -1;
    this.port.onmessage = ({ data: [order, ...given] }) => this.player[order](...given);
  }
  process(inputs, [[left, right]]) {
    this.player.render(left, right ?? left);
    if (this.player.step !== this.told) { this.told = this.player.step; this.port.postMessage(this.told); }
    return true;
  }
});`;
async function wake() {
  if (!sound) {
    sound = new AudioContext({ latencyHint: 'interactive' });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    // ファイルをじかに開いたときは、blob: を読めないブラウザーがある
    try { await sound.audioWorklet.addModule(url); } catch { await sound.audioWorklet.addModule(`data:text/javascript;charset=utf-8,${encodeURIComponent(WORKLET)}`); }
    URL.revokeObjectURL(url);
    node = new AudioWorkletNode(sound, 'slopdrum', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm, layout } });
    meter = new AnalyserNode(sound, { fftSize: 2048 });
    node.connect(meter).connect(sound.destination);
    node.port.onmessage = ({ data }) => { step = data - 1; if (playing) follow(); };
    tell();
  }
  await sound.resume();
}
const order = (...words) => node?.port.postMessage(words);
const tell = () => { order('use', song); $('text').value = write(song); };

const rows = TRACKS.map(([key, title], i) => {
  const row = document.createElement('div'), name = Object.assign(document.createElement('button'), { type: 'button', className: 'name', textContent: title });
  row.className = 'track'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', title); row.style.setProperty('--c', COLORS[i]);
  name.setAttribute('aria-label', `${title}を鳴らしてみる`);
  name.addEventListener('click', async () => { await wake(); order('hit', key, 0.9, undefined, key === 'bass' ? 440 * 2 ** ((pitch($('note').value) - 69) / 12) : undefined); });
  const steps = Array.from({ length: STEPS }, (_, at) => {
    const one = Object.assign(document.createElement('button'), { type: 'button', className: 'step' });
    // 押すたびに、ふつう、強く、弱く、なし
    one.addEventListener('click', () => { const line = song.bars[bar][key], now = line[at]; line[at] = key === 'bass' ? now === $('note').value ? '.' : $('note').value : { '.': 'x', x: 'X', X: 'o', o: '.' }[now]; draw(); tell(); });
    return one;
  });
  row.append(name, ...steps); $('grid').append(row);
  return { key, title, steps };
});
function draw() {
  for (const { key, title, steps } of rows) for (const [at, one] of steps.entries()) {
    const mark = song.bars[bar][key][at];
    one.dataset.loud = mark; one.textContent = key === 'bass' && mark !== '.' ? mark : '';
    one.setAttribute('aria-label', `${title} ${at + 1}: ${{ '.': 'なし', x: 'ふつう', X: '強く', o: '弱く' }[mark] ?? mark}`);
  }
  $('bars').replaceChildren(...song.bars.map((_, i) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: `${i + 1} 小節目` }); one.setAttribute('aria-pressed', String(i === bar)); one.addEventListener('click', () => { bar = i; held = true; draw(); $('bars').children[i].focus(); }); return one; }),
    ...song.bars.length < 8 ? [button('足す', () => { song.bars.splice(bar + 1, 0, structuredClone(song.bars[bar])); bar++; draw(); tell(); })] : [], ...song.bars.length > 1 ? [button('減らす', () => { song.bars.splice(bar, 1); bar = Math.min(bar, song.bars.length - 1); draw(); tell(); })] : []);
  for (const [name,,,,, usual] of KNOBS) { const knob = $(`knob-${name}`); knob.value = name in song ? song[name] : song.knobs[name] ?? usual; }
}
const button = (text, act) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: text }); one.addEventListener('click', act); return one; };
// 自分で小節を選んだあとは、勝手にめくらない
let held = false, shown = [];
function follow() {
  if (!(step >= 0)) return;
  const where = Math.floor(step / STEPS) % song.bars.length;
  if (!held && where !== bar) { bar = where; draw(); }
  for (const one of shown) one.classList.remove('now');
  shown = where === bar ? rows.map(({ steps }) => steps[step % STEPS]) : [];
  for (const one of shown) one.classList.add('now');
}
for (const [name, title, least, most, grain] of KNOBS) {
  const knob = Object.assign(document.createElement('input'), { type: 'range', id: `knob-${name}`, min: least, max: most, step: grain }), label = document.createElement('label');
  knob.addEventListener('input', () => { if (name in song) song[name] = Number(knob.value); else song.knobs[name] = Number(knob.value); tell(); });
  label.append(title, knob); $('knobs').append(label);
}
$('note').append(...PITCHES.map((name) => new Option(name, name, name === 'ラ1', name === 'ラ1')));

const change = (next) => { song = next; bar = 0; held = false; order('stop'); draw(); tell(); if (playing) order('start'); };
const press = (on) => { playing = on; $('go').textContent = on ? '■ 止める' : '▶ 鳴らす'; };
async function play() { await wake(); held = false; order('use', song); order('start'); press(true); frame(); }
$('go').addEventListener('click', () => { if (playing) { order('stop'); press(false); for (const one of shown) one.classList.remove('now'); } else void play(); });
$('guess').addEventListener('click', () => { change(guess()); $('said').textContent = ''; if (!playing) void play(); });
$('songs').append(...Object.entries(NAMES).map(([key, name]) => button(name, () => { const standard = Object.fromEntries(KNOBS.filter(([one]) => !(one in song)).map(([one,,,,, usual]) => [one, usual])); const next = read(texts[key]); next.knobs = { ...standard, ...next.knobs }; change(next); if (!playing) void play(); })));
$('clear').addEventListener('click', () => { for (const [key] of TRACKS) song.bars[bar][key].fill('.'); draw(); tell(); });
$('read').addEventListener('click', () => { try { change(read($('text').value)); $('said').textContent = '読みました。'; } catch (error) { if (!error.line) throw error; $('said').textContent = error.message; } });
$('save').addEventListener('click', () => {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([wav(record(wasm, layout, song))], { type: 'audio/wav' })), download: 'slopdrum.wav' });
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

const wave = $('wave'), pen = wave.getContext('2d'), points = new Float32Array(1000);
function frame() {
  pen.fillStyle = '#10152a'; pen.fillRect(0, 0, 1000, 90);
  pen.strokeStyle = '#ffd23f'; pen.lineWidth = 3; pen.beginPath();
  meter?.getFloatTimeDomainData(points);
  for (let i = 0; i < 1000; i += 2) pen.lineTo(i, 45 - points[i] * 48);
  pen.stroke();
  if (playing) requestAnimationFrame(frame);
}
draw(); frame(); $('text').value = write(song);
