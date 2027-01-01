// しゃべる機械の画面。文を読むのも、声を作るのも、Nim から作った関数がする
const { yomu, hanasu, hajimari, kao } = window;
const $ = (id) => document.getElementById(id);
const RATE = 22050;
const SAMPLES = { いかが: 'いかがでしたか？', 駅: 'まもなく、2番線に電車が参ります。黄色い線の内側まで、お下がりください。', 障害: '念のため、確認しました。原因は、いぬです。', 皇紀: 'ただいま、皇紀2687年です。', 早口: 'なまむぎ、なまごめ、なまたまご。', 歌: 'す[0]ろ[2]っぷ[4]は[5]　い[7]い[7]か[9]ん[9]じ[7]に[7]　で[5]き[4]ま[2]し[2]た[0]' };
const VOICES = ['低い声', '高い声', 'こども', 'ささやき', 'ロボット'];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let moras = []; let voice = VOICES[0]; let context; let playing; let wave; let starts; let shapes;

function button(box, name, tap, on) {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
  if (on !== undefined) one.setAttribute('aria-pressed', String(on));
  one.onclick = () => { if (on !== undefined) for (const other of box.children) other.setAttribute('aria-pressed', String(other === one)); tap(name); };
  box.append(one);
}

function read() {
  moras = JSON.parse(yomu($('text').value)); wave = null;
  $('moras').replaceChildren(...moras.map((mora) => {
    const one = document.createElement('div');
    if (mora.rest) { one.className = 'rest'; return one; }
    one.className = mora.whisper ? 'mora soft' : 'mora'; one.tabIndex = 0;
    one.append(document.createElement('i'), Object.assign(document.createElement('b'), { textContent: mora.kana }));
    one.setAttribute('role', 'slider'); one.setAttribute('aria-label', mora.kana); one.setAttribute('aria-orientation', 'vertical'); one.setAttribute('aria-valuemin', -12); one.setAttribute('aria-valuemax', 19);
    const set = (pitch) => { mora.pitch = Math.min(19, Math.max(-12, pitch)); one.style.setProperty('--p', mora.pitch); one.setAttribute('aria-valuenow', Math.round(mora.pitch * 10) / 10); wave = null; };
    set(mora.pitch);
    const drag = (event) => { const box = one.getBoundingClientRect(); set(Math.round((box.bottom - 36 - event.clientY) / 112 * 31 - 12)); };
    one.onpointerdown = (event) => { one.setPointerCapture(event.pointerId); drag(event); };
    one.onpointermove = (event) => { if (one.hasPointerCapture(event.pointerId)) drag(event); };
    one.onpointerup = () => speak();
    one.onkeydown = (event) => { const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key]; if (step) { event.preventDefault(); set(Math.round(mora.pitch) + step); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); speak(); } };
    return one;
  }));
  $('speak').disabled = $('save').disabled = !moras.length;
}

function prepare() {
  if (wave) return;
  wave = Float32Array.from(hanasu(moras.map((mora) => mora.pitch), voice, Number($('speed').value)));
  starts = hajimari(); shapes = kao();
}

async function speak() {
  if (!moras.length) return;
  stop(); prepare();
  context ??= new AudioContext();
  // iPhone は、押したときに起こさないと鳴らない
  await context.resume();
  const sound = context.createBuffer(1, wave.length, RATE); sound.copyToChannel(wave, 0);
  const one = new AudioBufferSourceNode(context, { buffer: sound });
  one.connect(context.destination); one.start();
  playing = { one, from: context.currentTime };
  $('speak').textContent = '止める'; $('face').classList.add('on');
  one.onended = () => { if (playing?.one === one) stop(); };
  requestAnimationFrame(move);
}

function stop() {
  const was = playing; playing = null;
  was?.one.stop();
  $('speak').textContent = 'しゃべる'; $('face').classList.remove('on');
  for (const one of $('moras').children) one.classList.remove('now');
  lips(0, 0.6);
}

function lips(open, wide) { $('lips').setAttribute('ry', 3 + open * 25); $('lips').setAttribute('rx', 14 + wide * 32); }

function move() {
  if (!playing) return;
  const t = context.currentTime - playing.from; const at = Math.floor(t / 0.02) * 3;
  if (at + 2 < shapes.length) lips(shapes[at + 2] > 0.1 ? shapes[at] : 0, shapes[at + 1]);
  const now = starts.findLastIndex((start) => start <= t);
  [...$('moras').children].forEach((one, i) => one.classList.toggle('now', i === now && !moras[i].rest));
  const box = $('moras'); const one = box.children[now];
  if (one && box.scrollWidth > box.clientWidth) box.scrollLeft = one.offsetLeft - box.offsetLeft - box.clientWidth / 2;
  requestAnimationFrame(move);
}

function blink() {
  $('eyes').style.display = 'none'; setTimeout(() => { $('eyes').style.display = ''; }, 130);
  setTimeout(blink, 2000 + Math.random() * 4000);
}

function save() {
  prepare();
  const data = new DataView(new ArrayBuffer(44 + wave.length * 2));
  const word = (at, text) => [...text].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); data.setUint32(4, 36 + wave.length * 2, true); word(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, RATE, true); data.setUint32(28, RATE * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true); word(36, 'data'); data.setUint32(40, wave.length * 2, true);
  wave.forEach((x, i) => data.setInt16(44 + i * 2, x * 32767, true));
  const url = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }));
  Object.assign(document.createElement('a'), { href: url, download: 'slopvoice.wav' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

for (const name in SAMPLES) button($('samples'), name, () => { $('text').value = SAMPLES[name]; read(); speak(); });
for (const name of VOICES) button($('voices'), name, () => { voice = name; wave = null; speak(); }, name === voice);
$('text').oninput = () => { stop(); read(); };
$('speak').onclick = () => (playing ? stop() : speak());
$('speed').onchange = () => { wave = null; speak(); };
$('again').onclick = () => { stop(); read(); };
$('save').onclick = save;
read(); lips(0, 0.6);
if (!calm) setTimeout(blink, 2000);
