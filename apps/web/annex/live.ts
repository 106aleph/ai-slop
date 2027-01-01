// ページの中で本当に動く部屋。中身は projects/ のものを WebAssembly にしただけで、書き直してはいない
import yoke from '../../../projects/slop8/games/yoke.asm?raw';
import kabe from '../../../projects/slop8/games/kabe.asm?raw';
import hebi from '../../../projects/slop8/games/hebi.asm?raw';
import song from '../../../projects/slopsynth/songs/slop.mml?raw';
import scene from '../../../projects/slopray/scenes/slop.slop?raw';
import queens from '../../../projects/slopwasm/examples/queens.slop?raw';
import primes from '../../../projects/slopwasm/examples/primes.slop?raw';
import life from '../../../projects/slopwasm/examples/life.slop?raw';
import mandelbrot from '../../../projects/slopwasm/examples/mandelbrot.slop?raw';
import programs from './live/programs.json';
import load, { type Engine } from './live/c.mjs';
import Painter from './ray.worker.ts?worker&inline';

/** 部屋を出るときに、止めるもの */
export type Leave = () => void;
let engine: Promise<Engine> | undefined;
const wake = () => engine ??= load();
let box: AudioContext | undefined;
const speaker = () => { box ??= new AudioContext(); void box.resume(); return box; };

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const one = Object.assign(document.createElement(tag), props);
  one.append(...inside);
  return one;
}
const editor = (label: string, value: string, rows: number) => { const area = make('textarea', { value, rows, spellcheck: false, autocapitalize: 'off' }); return { area, field: make('label', { className: 'editor' }, label, area) }; };
const say = () => { const line = make('p', { className: 'said' }); line.setAttribute('role', 'status'); return line; };

const KEYS: Record<string, number> = { ArrowLeft: 4, ArrowRight: 6, ArrowUp: 2, ArrowDown: 8, ' ': 5 };

async function slop8(room: HTMLElement): Promise<Leave> {
  const canvas = make('canvas', { width: 64, height: 32, className: 'pixels' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'ゲームの画面');
  const pen = canvas.getContext('2d')!;
  const { area, field } = editor('ゲームの中身（直して、遊び直せます）', yoke, 12);
  const said = say();
  const start = make('button', { type: 'button', className: 'main', textContent: '遊ぶ' });
  const games = ([['スロップよけ', yoke], ['壁打ち', kabe], ['ヘビ', hebi]] as const).map(([name, source], i) => {
    const one = make('button', { type: 'button', textContent: name });
    one.setAttribute('aria-pressed', String(!i));
    one.addEventListener('click', () => { area.value = source; for (const each of games) each.setAttribute('aria-pressed', String(each === one)); play(); one.blur(); });
    return one;
  });
  const pads = ([['◀', 4, '左'], ['▲', 2, '上'], ['▼', 8, '下'], ['▶', 6, '右']] as const).map(([mark, key, name]) => {
    const pad = make('button', { type: 'button', className: 'pad', textContent: mark });
    pad.setAttribute('aria-label', name);
    pad.addEventListener('pointerdown', (event) => { pad.setPointerCapture(event.pointerId); held |= 1 << key; });
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(kind, () => { held &= ~(1 << key); });
    return pad;
  });
  // 押しているあいだ、時間が戻る
  let undo = false;
  const regret = make('button', { type: 'button', className: 'undo', textContent: '◀◀ なかったことにする', disabled: true });
  regret.addEventListener('pointerdown', (event) => { regret.setPointerCapture(event.pointerId); undo = true; });
  for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) regret.addEventListener(kind, () => { undo = false; });
  room.append(make('div', { className: 'stage' }, canvas, make('div', { className: 'pads' }, ...pads)), make('div', { className: 'row' }, start, regret, ...games), said, field);
  const c = await wake();
  let [held, frame, running, last, owed] = [0, 0, false, 0, 0];
  let tone: GainNode | undefined;
  const draw = () => {
    const [at, wide] = c._slop8_big() ? [c._slop8_dots(), 128] : [c._slop8_screen(), 64];
    if (canvas.width !== wide) [canvas.width, canvas.height] = [wide, wide / 2];
    const image = pen.createImageData(wide, wide / 2);
    for (let i = 0; i < wide * wide / 2; i++) { const on = c.HEAPU8[at + i]; image.data.set(on ? [155, 227, 122, 255] : [24, 42, 28, 255], i * 4); }
    pen.putImageData(image, 0, 0);
  };
  const hush = () => { if (tone && box) tone.gain.setTargetAtTime(0, box.currentTime, 0.01); };
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    owed = Math.min(4, owed + (now - last) / (1000 / 60));
    last = now;
    for (; owed >= 1 && running; owed--) {
      if (undo) { c._slop8_back(); if (tone && box) tone.gain.setTargetAtTime(0, box.currentTime, 0.005); continue; }
      const state = c._slop8_frame(held, 60);
      running = state > 0;
      if (tone && box) tone.gain.setTargetAtTime(state > 1 ? 0.06 : 0, box.currentTime, 0.005);
    }
    draw();
    regret.setAttribute('aria-pressed', String(undo));
    if (!running) { regret.disabled = true; cancelAnimationFrame(frame); hush(); const trouble = c._slop8_trouble(); said.textContent = trouble ? `止まりました: ${c.UTF8ToString(trouble)}` : 'おしまい。「遊ぶ」で、もう一度できます。'; }
  };
  const play = () => {
    cancelAnimationFrame(frame);
    const size = c.ccall('slop8_start', 'number', ['string', 'number'], [area.value, Math.floor(Math.random() * 2 ** 31)]);
    if (!size) { running = false; hush(); said.textContent = `${c._why_line(0)} 行目: ${c.UTF8ToString(c._why_text(0))}`; return; }
    if (!tone) { const sound = speaker(); tone = new GainNode(sound, { gain: 0 }); const voice = new OscillatorNode(sound, { type: 'square', frequency: 440 }); voice.connect(tone).connect(sound.destination); voice.start(); }
    said.textContent = `${size} バイトのゲームです。矢印キーか、下のボタンで動きます。当たっても、なかったことにできます。`;
    regret.disabled = false;
    [running, last, owed] = [true, performance.now(), 0];
    frame = requestAnimationFrame(tick);
    canvas.scrollIntoView({ block: 'nearest' });
  };
  start.addEventListener('click', () => { play(); start.blur(); });
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Backspace' && running && event.target !== area) { event.preventDefault(); undo = event.type === 'keydown'; return; }
    const code = KEYS[event.key];
    if (code === undefined || !running || event.target === area) return;
    event.preventDefault();
    if (event.type === 'keydown') held |= 1 << code; else held &= ~(1 << code);
  };
  addEventListener('keydown', key);
  addEventListener('keyup', key);
  draw();
  return () => { running = false; cancelAnimationFrame(frame); hush(); tone?.disconnect(); removeEventListener('keydown', key); removeEventListener('keyup', key); };
}

const TUNES: Record<string, string> = {
  'スロップのテーマ': song,
  'かえる': '# だれでも知っている曲。B は、2 小節おくれて追いかける\nA: t132 @t v13 l4 o4 q7\ncdefedcr efgagfer crcrcrcr l8 ccddeeff l4 edcr\nB: t132 @n v8 l4 o5 q7\nr1r1 r1r1 cdefedcr efgagfer l4 crcr\n',
  'たぶん動く音': '# 直して、鳴らしてみてください\nA: t160 @p v12 l16 o5\n[ cegbgegb >c<gec<bgec> ]4 c2\nC: t160 @s v10 l8 o2\n[ c>c<c>c< g>g<g>g< ]4 c2\n',
};
async function slopsynth(room: HTMLElement): Promise<Leave> {
  const { area, field } = editor('楽譜', song, 10);
  const canvas = make('canvas', { width: 900, height: 150, className: 'wave' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '音の形');
  const pen = canvas.getContext('2d')!;
  const said = say();
  const go = make('button', { type: 'button', className: 'main', textContent: '鳴らす' });
  const roll = make('img', { className: 'roll', alt: '曲の絵。横が時間、縦が音の高さ', hidden: true });
  const picks = Object.entries(TUNES).map(([name, text]) => { const one = make('button', { type: 'button', textContent: name }); one.addEventListener('click', () => { area.value = text; void play(); }); return one; });
  const any = make('button', { type: 'button', className: 'any', textContent: 'てきとうな曲' });
  room.append(canvas, make('div', { className: 'row' }, go, any, ...picks), said, roll, field);
  const c = await wake();
  any.addEventListener('click', () => { area.value = c.UTF8ToString(c._synth_any(Math.floor(Math.random() * 1e6))); void play(); });
  let source: AudioBufferSourceNode | undefined;
  let [began, frame] = [0, 0];
  let peaks: number[] = [];
  const draw = (part: number) => {
    const { width: w, height: h } = canvas;
    pen.fillStyle = '#10152a';
    pen.fillRect(0, 0, w, h);
    for (const [i, peak] of peaks.entries()) { pen.fillStyle = i / peaks.length < part ? '#ffd23f' : '#7f8ce0'; const tall = Math.max(2, peak * h * 0.95); pen.fillRect(i * 4, (h - tall) / 2, 3, tall); }
  };
  const stop = () => { if (source) { source.onended = null; source.stop(); source = undefined; } cancelAnimationFrame(frame); go.textContent = '鳴らす'; draw(0); };
  const play = async () => {
    stop();
    const frames = c.ccall('synth_make', 'number', ['string'], [area.value]);
    if (!frames) { said.textContent = `${c._why_line(1) ? `${c._why_line(1)} 行目: ` : ''}${c.UTF8ToString(c._why_text(1))}`; return; }
    roll.src = `data:image/svg+xml,${encodeURIComponent(c.UTF8ToString(c._synth_picture()))}`;
    roll.hidden = false;
    const at = c._synth_samples() / 4;
    const sound = speaker();
    const buffer = sound.createBuffer(2, frames, 44100);
    for (const side of [0, 1]) { const to = buffer.getChannelData(side); for (let i = 0; i < frames; i++) to[i] = c.HEAPF32[at + i * 2 + side]!; }
    const wave = buffer.getChannelData(0);
    const width = Math.ceil(frames / 225);
    peaks = Array.from({ length: 225 }, (_, i) => { let most = 0; for (let j = i * width; j < Math.min(frames, (i + 1) * width); j += 7) most = Math.max(most, Math.abs(wave[j]!)); return most; });
    source = new AudioBufferSourceNode(sound, { buffer });
    source.connect(sound.destination);
    source.onended = stop;
    source.start();
    began = sound.currentTime;
    go.textContent = '止める';
    said.textContent = `音 ${c._synth_notes()} 個、${(frames / 44100).toFixed(1)} 秒。`;
    const follow = () => { draw((sound.currentTime - began) / buffer.duration); frame = requestAnimationFrame(follow); };
    follow();
  };
  go.addEventListener('click', () => { if (source) stop(); else void play(); });
  draw(0);
  return stop;
}

async function slopray(room: HTMLElement): Promise<Leave> {
  const [width, height] = [480, 320];
  const canvas = make('canvas', { width, height, className: 'picture' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '描いている絵');
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#1b2230';
  pen.fillRect(0, 0, width, height);
  const { area, field } = editor('場面（直して、描き直せます）', scene, 14);
  const said = say();
  const go = make('button', { type: 'button', className: 'main', textContent: '描く' });
  const halt = make('button', { type: 'button', textContent: '止める', disabled: true });
  const any = make('button', { type: 'button', className: 'any', textContent: 'てきとうな場面' });
  let turn = 0;
  const around = ([['↺', -1, '左へ回って見る'], ['↻', 1, '右へ回って見る']] as const).map(([mark, way, name]) => {
    const one = make('button', { type: 'button', textContent: mark });
    one.setAttribute('aria-label', name);
    one.addEventListener('click', () => { turn += way / 12; paint(); });
    return one;
  });
  room.append(canvas, make('div', { className: 'row' }, go, halt, any, ...around), said, field);
  let painter: Worker | undefined;
  const stop = () => { painter?.terminate(); painter = undefined; halt.disabled = true; };
  const paint = (text: string | number = area.value) => {
    stop();
    painter = new Painter();
    halt.disabled = false;
    said.textContent = '光をたどっています。';
    painter.postMessage({ scene: text, width, height, rounds: 64, turn });
    painter.onmessage = ({ data }: MessageEvent<{ why?: string; text?: string; clean: boolean; picture: Uint8ClampedArray<ArrayBuffer>; round: number; rounds: number; shapes: number }>) => {
      if (data.why) { said.textContent = data.why; stop(); return; }
      if (data.text) { area.value = data.text; return; }
      if (data.clean || data.round < 4) pen.putImageData(new ImageData(new Uint8ClampedArray(data.picture.buffer), width, height), 0, 0);
      said.textContent = `形 ${data.shapes} 個。1 点あたり、光 ${data.round} / ${data.rounds} 本。${data.round < 4 ? 'まだざらざらです。' : ''}`;
      if (data.round === data.rounds) { said.textContent += 'できました。'; stop(); }
    };
  };
  go.addEventListener('click', () => paint());
  any.addEventListener('click', () => { turn = 0; paint(Math.floor(Math.random() * 1e6)); });
  halt.addEventListener('click', () => { stop(); said.textContent += '止めました。'; });
  paint();
  return stop;
}

async function slopwasm(room: HTMLElement): Promise<Leave> {
  const all = { queens: ['クイーンの置き方', queens], primes: ['素数', primes], mandelbrot: ['マンデルブロ集合', mandelbrot], life: ['ライフゲーム', life] } as const;
  type Name = keyof typeof all;
  const code = make('pre', { className: 'code', tabIndex: 0 });
  const out = make('pre', { className: 'out', tabIndex: 0 });
  const count = make('input', { type: 'number', min: '1', max: '11', value: '8' });
  const ask = make('label', { className: 'ask' }, '盤の大きさ', count);
  const go = make('button', { type: 'button', className: 'main', textContent: '動かす' });
  let now: Name = 'queens';
  let timer = 0;
  const picks = (Object.keys(all) as Name[]).map((name) => { const one = make('button', { type: 'button', textContent: all[name][0] }); one.addEventListener('click', () => { now = name; show(); void run(); }); return one; });
  const show = () => { code.textContent = all[now][1]; ask.hidden = now !== 'queens'; for (const [i, one] of picks.entries()) one.setAttribute('aria-pressed', String(Object.keys(all)[i] === now)); };
  const run = async () => {
    clearInterval(timer);
    const bytes = Uint8Array.from(atob(programs[now]), (one) => one.charCodeAt(0));
    const said: string[] = [];
    const { instance } = await WebAssembly.instantiate(bytes, { slop: { 表示: (n: bigint) => said.push(`${n}  `), 表示する小数: (n: number) => said.push(`${n}  `), 文字: (n: bigint) => said.push(String.fromCodePoint(Number(n))) } });
    if (now === 'life') { live(instance.exports as unknown as Life, bytes.length); return; }
    const start = instance.exports['はじめ'] as (...size: bigint[]) => bigint | undefined;
    const size = Math.min(11, Math.max(1, Math.round(Number(count.value) || 8)));
    count.value = String(size);
    const began = performance.now();
    const answer = now === 'queens' ? start(BigInt(size)) : start();
    const took = performance.now() - began;
    out.textContent = `${now === 'queens' ? `${size} 個のクイーンの置き方は ${answer} 通り` : said.join('').trimEnd()}\n\n${bytes.length} バイトの WebAssembly、${took < 1 ? '1 ミリ秒もかからず' : `${Math.round(took)} ミリ秒`}`;
  };
  // でたらめに置いて、1 世代ずつ進める
  interface Life { 置く(x: bigint, y: bigint, alive: bigint): void; 見る(x: bigint, y: bigint): bigint; 進める(): bigint }
  const live = (game: Life, size: number) => {
    const all = Array.from({ length: 32 }, (_, y) => Array.from({ length: 64 }, (_, x) => [BigInt(x), BigInt(y)] as const));
    for (const line of all) for (const [x, y] of line) game.置く(x, y, Math.random() < 0.28 ? 1n : 0n);
    let age = 0;
    const step = () => { const alive = game.進める(); out.textContent = `${all.map((line) => line.map(([x, y]) => game.見る(x, y) ? '#' : ' ').join('')).join('\n')}\n\n${++age} 世代目、${alive} 個。${size} バイトの WebAssembly`; };
    step();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) timer = window.setInterval(step, 110);
  };
  go.addEventListener('click', () => void run());
  room.append(make('div', { className: 'row' }, ...picks, ask, go), out, code);
  show();
  await run();
  return () => clearInterval(timer);
}

async function slopsheet(room: HTMLElement): Promise<Leave> {
  room.append(make('iframe', { src: 'annex/slopsheet.html', title: '表計算' }));
  return () => {};
}

/** 自分のページを持っている部屋。docs/annex/ の 1 枚を、そのまま開く。高さは中身に合わせる */
export const framed = (name: string, title: string) => async (room: HTMLElement): Promise<Leave> => {
  const frame = make('iframe', { src: `annex/${name}.html`, title, className: 'page' });
  const watch = new ResizeObserver(() => { const body = frame.contentDocument?.body; if (body) frame.style.height = `${Math.ceil(body.getBoundingClientRect().height)}px`; });
  frame.addEventListener('load', () => { const body = frame.contentDocument!.body; body.style.padding = '0'; watch.observe(body); });
  room.append(frame);
  return () => watch.disconnect();
};

export const LIVE: Record<string, (room: HTMLElement) => Promise<Leave>> = { slop8, slopsynth, slopray, slopwasm, slopsheet };
