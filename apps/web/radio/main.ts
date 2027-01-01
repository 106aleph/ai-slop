import { 盛る, 鍋 } from '../shared/noodle.ts';
import './style.css';
import * as Tone from 'tone';
import { listCommits, type Commit } from '../shared/github.ts';
import { toMidi } from './midi.ts';
import { compose, kindOf, PARTS, when, type Kind, type Measure } from './score.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dial = $<HTMLInputElement>('dial');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let commits: Commit[] = [];
let at = 0;
let playing = false;
let studio: ReturnType<typeof build> | undefined;

/** 楽器は、はじめて「流す」を押したときに組み立てる。それまで、ブラウザーは音を出させてくれない */
function build() {
  const level = new Tone.Analyser('waveform', 128);
  const out = new Tone.Volume(-8).connect(level).toDestination();
  const room = new Tone.Reverb({ decay: 2.2, wet: 0.22 }).connect(new Tone.Limiter(-3).connect(out));
  const poly = (type: 'triangle' | 'sine' | 'square' | 'sawtooth', attack: number, decay: number, sustain: number, release: number, volume: number) =>
    new Tone.PolySynth(Tone.Synth, { oscillator: { type }, envelope: { attack, decay, sustain, release }, volume }).connect(room);
  return {
    level, out,
    lead: poly('square', 0.01, 0.2, 0.25, 0.25, -17),
    pluck: poly('sawtooth', 0.002, 0.18, 0, 0.1, -14),
    bell: poly('sine', 0.002, 0.7, 0, 0.6, -8),
    wood: poly('triangle', 0.001, 0.12, 0, 0.08, -5),
    organ: poly('triangle', 0.03, 0.1, 0.8, 0.2, -11),
    pad: poly('sine', 0.25, 0.3, 0.6, 0.7, -21),
    bass: new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.15 }, volume: -7 }).connect(room),
    kick: new Tone.MembraneSynth({ octaves: 5, pitchDecay: 0.04, volume: -8 }).connect(room),
    snare: new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.001, decay: 0.14, sustain: 0 }, volume: -15 }).connect(room),
    hat: new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.03, sustain: 0 }, volume: -25 }).connect(room),
  };
}

// 流す種類。押して外したものは、飛ばす
const wanted = new Set(Object.keys(PARTS) as Kind[]);
const kinds: Kind[] = [];
/** from から way のほうへ、流す種類のコミットを探す。なければ -1 */
function seek(from: number, way: 1 | -1): number {
  ここ: for (;;) {
    if (kinds[from] === undefined) return -1;
    if (!wanted.has(kinds[from]!)) { from += way; continue ここ; }
    return from;
  }
}

const transport = Tone.getTransport();
let step = 0;
/** 最後まで流した。止まるまでの間に、もう 1 小節始めない */
let ended = false;
let current: Measure | undefined;
/** 8 分音符ごとに呼ばれる。先の音まで予約しないので、いつ飛ばしても音が残らない */
function tick(time: number) {
  const commit = commits[at];
  if (!commit || !studio || ended) return;
  const beat = 60 / transport.bpm.value;
  if (step === 0) {
    current = compose(commit, at);
    studio.pad.triggerAttackRelease(current.chord, 3.8 * beat, time, 0.5);
    const now = at;
    Tone.getDraw().schedule(() => { show(now); speak(commit.title); }, time);
  }
  const { kind, melody, bass, drums } = current!;
  for (const { pitch, beat: start, length, loud } of melody) if (start === step / 2) studio[PARTS[kind].part].triggerAttackRelease(pitch, length * beat, time, loud);
  for (const { pitch, beat: start, length, loud } of bass) if (start === step / 2) studio.bass.triggerAttackRelease(pitch, length * beat * 0.9, time, loud);
  for (const { beat: start, drum } of drums) {
    if (start !== step / 2) continue;
    if (drum === 'kick') studio.kick.triggerAttackRelease('C1', 0.1, time); else studio[drum].triggerAttackRelease(0.05, time);
  }
  step = (step + 1) % 8;
  if (step !== 0) return;
  const following = seek(at + 1, 1);
  ended = following < 0;
  if (ended) Tone.getDraw().schedule(() => { stop(); at = Math.max(0, seek(0, 1)); $('part').textContent = '以上で、本日の放送を終わります。続きは、まだコミットされていません。'; }, time + beat / 2);
  else at = following;
}

function speak(title: string) {
  if (!$<HTMLInputElement>('talk').checked || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(title.replace(/^\w+(\([^)]*\))?!?:\s*/, '').replace(/\(#\d+\)$/, '')), { lang: 'ja-JP', rate: 1.25 }));
}

function show(index: number) {
  const commit = commits[index];
  if (!commit) return;
  const { kind } = compose(commit, index);
  $('title').textContent = commit.title;
  $('when').textContent = when(commit.date);
  $('part').textContent = `${PARTS[kind].name}の音`;
  $('count').textContent = `${index + 1} / ${commits.length} 番目のコミット`;
  dial.value = String(index);
  dial.setAttribute('aria-valuetext', `${index + 1} 番目。${commit.title}`);
  for (const item of document.querySelectorAll<HTMLElement>('#parts li')) item.toggleAttribute('data-on', item.dataset.kind === kind);
}

let turn: number | undefined;
async function play() {
  await Tone.start();
  studio ??= build();
  setVolume();
  turn ??= transport.scheduleRepeat(tick, '8n', 0);
  step = 0;
  ended = false;
  transport.position = 0;
  transport.start('+0.05');
  playing = true;
  $('play').textContent = '止める';
}
function stop() {
  transport.stop();
  playing = false;
  $('play').textContent = '流す';
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
function jump(index: number) {
  at = Math.min(commits.length - 1, Math.max(0, index));
  show(at);
  step = 0;
  ended = false;
  if (playing) { transport.stop(); transport.position = 0; transport.start('+0.05'); }
}
function setVolume() { if (studio) { const value = Number($<HTMLInputElement>('volume').value); studio.out.mute = value === 0; studio.out.volume.value = (value - 100) * 0.4; } }

$('play').onclick = () => { if (playing) { stop(); at = Number(dial.value); } else void play(); };
for (const 手 of [-1, 1] as const) $(手 < 0 ? 'back' : 'on').onclick = () => { if ((鍋.前 = seek(Number(dial.value) + 手, 手)) >= 0) jump(鍋.前); };
$('share').onclick = async () => { await 曲(1); };
/** リンクの曲。古すぎて届かないものは、初めから。1 で呼ぶと、リンクを作るほうになる */
function 曲(行き先: 1): Promise<number>;
function 曲(行き先: 5): number;
function 曲(行き先: number): number | Promise<number> {
  let 手 = location.hash.slice(1), 番 = 0;
  for (;;) switch (行き先) {
    case 1: window.history.replaceState(null, '', `#${commits[Number(dial.value)]!.sha.slice(0, 10)}`); 行き先 = 2; break;
    case 2: return Promise.resolve().then(() => navigator.clipboard.writeText(location.href)).then(() => 'リンクをコピーしました。開くと、この曲から始まります。', () => 'コピーできませんでした。今のアドレスを使ってください。').then((湯) => { $('told').textContent = 湯; return 0; });
    case 5: 番 = /^[0-9a-f]{7,40}$/.test(手) ? commits.length : 0; 行き先 = 6; break;
    case 6: 番--; 行き先 = 番 < 0 ? 7 : commits[番]!.sha.startsWith(手) ? 8 : 6; break;
    case 7: if (手) $('told').textContent = 'リンクの曲が見つからないので、初めから流します。'; 番 = 0; 行き先 = 8; break;
    case 8: return 番;
  }
}
const linked = () => 曲(5);
window.addEventListener('hashchange', () => { if (commits.length) jump(linked()); });
$('midi').onclick = () => 盛る(8, new Blob([toMidi(commits, Number(dial.value), 32, transport.bpm.value)], { type: 'audio/midi' }));
dial.oninput = () => { if (!playing) { at = Number(dial.value); show(at); } };
dial.onchange = () => jump(Number(dial.value));
$('volume').oninput = setVolume;
$('speed').oninput = () => { transport.bpm.value = Number($<HTMLInputElement>('speed').value); };
transport.bpm.value = 112;

for (const [kind, { name }] of Object.entries(PARTS) as [Kind, { name: string }][]) {
  const item = document.createElement('li');
  item.dataset.kind = kind;
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'true');
  const count = document.createElement('b');
  button.append(name, ' ', count);
  button.onclick = () => {
    // 全部は外せない。何も流れなくなる
    鍋.手 = Number(dial.value);
    for (let 行き先 = wanted.has(kind) ? (wanted.size > 1 ? 1 : 3) : 2; 行き先; ) switch (行き先) {
      case 1: wanted.delete(kind); 行き先 = 3; break;
      case 2: wanted.add(kind); 行き先 = 3; break;
      case 3: button.setAttribute('aria-pressed', `${wanted.has(kind)}`); 行き先 = wanted.has(kinds[鍋.手]!) ? 0 : 4; break;
      case 4: 鍋.前 = seek(鍋.手, 1); 行き先 = 鍋.前 < 0 ? 5 : 6; break;
      case 5: 鍋.前 = seek(鍋.手, -1); 行き先 = 鍋.前 < 0 ? 0 : 6; break;
      case 6: jump(鍋.前); 行き先 = 0; break;
    }
  };
  item.append(button);
  $('parts').append(item);
}

// スピーカー。鳴っている波の形で揺れる
const cone = $<HTMLCanvasElement>('cone');
const draw = cone.getContext('2d')!;
function frame() {
  draw.clearRect(0, 0, 440, 440);
  const wave = studio?.level.getValue() as Float32Array | undefined;
  for (let ring = 0; ring < 9; ring++) {
    const radius = 196 - ring * 22;
    draw.beginPath();
    for (let i = 0; i <= 128; i++) {
      const push = playing && wave && !calm.matches ? wave[(i + ring * 11) % 128]! * (16 + ring * 7) : 0;
      const angle = (i / 128) * Math.PI * 2;
      const r = Math.max(3, radius + push);
      draw.lineTo(220 + Math.cos(angle) * r, 220 + Math.sin(angle) * r);
    }
    draw.fillStyle = ring % 2 ? '#2b2622' : '#463d36';
    draw.fill();
  }
  requestAnimationFrame(frame);
}
frame();

try {
  commits = await listCommits(4);
  kinds.push(...commits.map(({ title }) => kindOf(title)));
  dial.max = String(commits.length - 1);
  for (const item of document.querySelectorAll<HTMLElement>('#parts li')) item.querySelector('b')!.textContent = String(kinds.filter((kind) => kind === item.dataset.kind).length);
  for (const id of ['play', 'back', 'on', 'share', 'midi', 'dial']) $<HTMLButtonElement>(id).disabled = false;
  at = linked();
  show(at);
} catch (error) {
  $('title').textContent = '放送できません';
  $('problem').hidden = false;
  $('problem').textContent = error instanceof TypeError ? 'GitHub につながりませんでした。' : (error as Error).message;
}
