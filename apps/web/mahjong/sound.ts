// 効果音。曲は music.ts にある。どれも録音は使わず、波を重ねて、その場で作る。
// どの音も「いつ鳴らすか」を受け取るので、拍に合わせて並べられる。

import { cuesOf, type Beat } from './cues.ts';
import { bake, EFFECTS, RATE, STEPS, type Effect } from './effects.ts';
import { Music } from './music.ts';

/** 440 Hz から半音でいくつ離れているか */
const hertz = (note: number) => 440 * 2 ** (note / 12);
/** 叫びのもとになる波の高さ。これを速く回して、上げ下げする */
const CROWD = 600;
/** 叫びの歪ませ方 */
const TUBE = Float32Array.from({ length: 513 }, (_, i) => Math.tanh(((i - 256) / 256) * 5));
/** 少しずつ高さの違う 8 人の声を、先に 1 本に混ぜておく。1 声ごとに 8 つ鳴らすと、iPhone では画面まで遅くなる */
function crowd(box: BaseAudioContext): AudioBuffer {
  const length = box.sampleRate * 2;
  const mixed = box.createBuffer(1, length, box.sampleRate);
  const data = mixed.getChannelData(0);
  const size = 2048;
  // 6 倍音まで。いちばん高く回しても、耳障りな折り返しが出ない
  const cycle = (square: boolean) => Float32Array.from({ length: size + 1 }, (_, i) => { let sum = 0; for (let n = 1; n <= 6; n++) if (!square || n % 2) sum += (square ? 4 : n % 2 ? 2 : -2) / (n * Math.PI) * Math.sin((i / size) * Math.PI * 2 * n); return sum; });
  const [saw, square] = [cycle(false), cycle(true)];
  for (const [k, cents] of [-17, -11, -6, -2, 2, 6, 11, 17].entries()) {
    const wave = k % 3 === 1 ? square : saw;
    // 端がつながるように、きりのいい回数だけ回す
    const step = (Math.round(CROWD * 2 * 2 ** (cents / 1200)) * size) / length;
    for (let i = 0; i < length; i++) data[i]! += wave[Math.floor((i * step) % size)]! * 0.16;
  }
  return mixed;
}

// ---- キュインの鳴き方 ----
/**
 * 声の色。糸は、あがった瞬間だけの、明るい声。叫びは、そのほかの場面の声。
 * 叫びは、高いところから一瞬で落ちて（キュ）、下から跳ね上がる（イーン）。8 つの声を少しずつずらして重ね、歪ませて、低い音と高すぎる音を削る。
 * 場面の違いは、声の色ではなく、鳴き方と回数で付ける。丸い声や電子音を混ぜると、別の機械に聞こえるため。
 */
type Wave = '糸' | '叫び';
/** 1 声。late 秒後に、from から to ヘルツへ、rise 秒で跳ねる */
interface Cry { late: number; from: number; to: number; rise: number; length: number; gain?: number; sway?: number; rate?: number }
/** 鳴る場面。上の 2 つは、結果が出る前の知らせ。太鼓も衝撃も付けず、声だけにして、当たった瞬間と間違えないようにする */
export const KYUINS = ['先バレ', '確定の先バレ', '立直', '当たり', '余韻', '掛け声', '役', '昇格', '発表'] as const;
export type Kyuin = (typeof KYUINS)[number];
/** その場面の鳴き方。chirps が多いほど、前置きが長い。land は、最後に伸びはじめる時刻 */
export function cry(kind: Kyuin, chirps: number): { land: number; wave: Wave; cries: Cry[] } {
  const many = (n: number, one: (i: number) => Cry) => Array.from({ length: n }, (_, i) => one(i));
  const last = (wave: Wave, land: number, before: Cry[], end: Omit<Cry, 'late'>) => ({ land, wave, cries: [...before, { late: land, ...end }] });
  switch (kind) {
    // キュキュキュイーン。高くなりながら畳みかける。これが鳴るのは、あがった瞬間だけ
    case '当たり': return last('糸', chirps * 0.088, many(chirps, (i) => ({ late: i * 0.088, from: 560 * 1.06 ** i, to: 1750 * 1.06 ** i, rise: 0.055, length: 0.078 })), { from: 640, to: 2750, rise: 0.13, length: 1.05, sway: 0.03 });
    // ……キュイーーン。1 回だけ、まっすぐ伸びて、こだまする
    case '先バレ': return last('叫び', 0, [], { from: 620, to: 2500, rise: 0.11, length: 1.5, sway: 0.012, rate: 12 });
    // ピリリリリリ、キュイーン。2 つの高さを、細かく行き来する
    case '確定の先バレ': { const n = chirps + 5; return last('叫び', n * 0.052, many(n, (i) => ({ late: i * 0.052, from: i % 2 ? 1976 : 1480, to: i % 2 ? 2093 : 1568, rise: 0.02, length: 0.05 })), { from: 740, to: 2960, rise: 0.1, length: 1.3, sway: 0.02, rate: 14 }); }
    // ギュン、ギュイーーーン。低いところから、うなって上がる
    case '立直': return last('叫び', 0.2, [{ late: 0, from: 310, to: 980, rise: 0.1, length: 0.18 }], { from: 310, to: 1760, rise: 0.38, length: 1.35, sway: 0.035, rate: 10 });
    // キュイン、キュイーン
    case '掛け声': return last('叫び', 0.2, [{ late: 0, from: 590, to: 2090, rise: 0.06, length: 0.18 }], { from: 590, to: 2350, rise: 0.08, length: 0.95, sway: 0.02 });
    // キュキュン
    case '役': return last('叫び', chirps * 0.085, many(chirps, (i) => ({ late: i * 0.085, from: 700, to: 2090, rise: 0.045, length: 0.078 })), { from: 700, to: 2350, rise: 0.05, length: 0.42 });
    // キュイ、キュイ、キュイ、キュイーン。ド、ミ、ソ、ドと上がる
    case '昇格': { const step = 0.125 + chirps * 0.006; return last('叫び', step * 3, [1, 1.26, 1.5].map((times, i) => ({ late: i * step, from: 392 * times, to: 1568 * times, rise: 0.06, length: step * 0.94 })), { from: 784, to: 3136, rise: 0.09, length: 1, sway: 0.02, rate: 14 }); }
    // キュイン、キュイン、キュイーン。同じ高さで、くり返す
    case '余韻': { const n = Math.min(5, chirps); return last('叫び', n * 0.165, many(n, (i) => ({ late: i * 0.165, from: 560, to: 2240, rise: 0.065, length: 0.155 })), { from: 560, to: 2240, rise: 0.08, length: 0.8, sway: 0.03 }); }
    // ギュイイイイ、キーン。ふるえながら上りつめて、一瞬だまってから、突き抜ける
    case '発表': { const long = 0.34 + chirps * 0.05; return last('叫び', long + 0.07, [{ late: 0, from: 330, to: 2090, rise: long * 0.95, length: long, sway: 0.05, rate: 22 }], { from: 1040, to: 3140, rise: 0.05, length: 1.05, sway: 0.02, rate: 14 }); }
  }
}

/** 確定の音が鳴り始めてから、キュイーンと伸びて、衝撃が来るまで（秒） */
export const landOf = (level: number) => cry('当たり', 3 + level).land + 0.12;

export class Sound {
  readonly box: BaseAudioContext;
  #out: GainNode;
  #room: GainNode;
  #noise: AudioBuffer;
  #music: Music;

  #crowd: AudioBuffer;
  #places = new Map<string, AudioNode>();
  #sides: GainNode;
  #echo: GainNode;

  /** 焼き上がった効果音。「名前 何番め」で引く */
  #baked = new Map<string, AudioBuffer>();
  /** 次に鳴らすのは、何番めか */
  #turns = new Map<Effect, number>();
  #kiln: Worker | null;

  /** kiln は、効果音を焼く裏方。なければ、鳴らすときにその場で焼く */
  constructor(box: BaseAudioContext, kiln: Worker | null = null) {
    this.box = box;
    this.#kiln = kiln;
    if (kiln) {
      kiln.onmessage = ({ data: { name, way, wave } }: MessageEvent<{ name: Effect; way: number; wave: Float32Array<ArrayBuffer> }>) => this.#shelve(name, way, wave);
      kiln.onerror = () => { this.#kiln = null; };
      // はじめに 1 通りずつ焼いておく。残りは、鳴らすたびに、次の分だけを焼く
      for (const name of Object.keys(EFFECTS) as Effect[]) { const way = STEPS.has(name) ? 0 : Math.floor(Math.random() * EFFECTS[name].ways); this.#turns.set(name, way); kiln.postMessage({ name, way }); }
    }
    // 重ねても割れないように、最後でまとめて押さえる
    const limit = new DynamicsCompressorNode(box, { threshold: -9, knee: 4, ratio: 16, attack: 0.002, release: 0.12 });
    this.#out = new GainNode(box, { gain: 1.5 });
    // それでも飛び出した山は、角を丸めて 1 の中に収める
    const soft = new WaveShaperNode(box, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i - 512) / 512 * 1.25) * 0.97) });
    this.#out.connect(limit).connect(soft).connect(box.destination);
    const length = Math.ceil(box.sampleRate * 2);
    this.#noise = box.createBuffer(1, length, box.sampleRate);
    const data = this.#noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    // 広い部屋の響き。左右で違う雑音にすると、広がって聞こえる
    const hall = box.createBuffer(2, Math.ceil(box.sampleRate * 2.2), box.sampleRate);
    for (const side of [0, 1]) { const wave = hall.getChannelData(side); for (let i = 0; i < wave.length; i++) wave[i] = (Math.random() * 2 - 1) * (1 - i / wave.length) ** 3.2; }
    this.#room = new GainNode(box, { gain: 1.3 });
    this.#room.connect(new ConvolverNode(box, { buffer: hall })).connect(this.#out);
    this.#music = new Music(box, this.#out);
    this.#crowd = crowd(box);
    // 叫びを、左右へほんの少し遅らせて広げるところと、こだま。全部の声で、1 つずつを使い回す
    this.#sides = new GainNode(box);
    for (const [late, pan] of [[0.011, -0.9], [0.017, 0.9]] as const) this.#sides.connect(new DelayNode(box, { delayTime: late })).connect(new StereoPannerNode(box, { pan })).connect(new GainNode(box, { gain: 0.4 })).connect(this.#out);
    this.#echo = new GainNode(box);
    for (const [n, pan] of [[1, -0.6], [2, 0.6], [3, -0.3]] as const) this.#echo.connect(new DelayNode(box, { delayTime: n * 0.17 })).connect(new StereoPannerNode(box, { pan })).connect(new GainNode(box, { gain: 0.3 / n })).connect(this.#out);
  }
  get now() { return this.box.currentTime + 0.005; }

  /** 出口。wet は響きの量、pan は左右 */
  #to(gain: number, at: number, length: number, { wet = 0.3, pan = 0, attack = 0.003 }: { wet?: number; pan?: number; attack?: number } = {}): GainNode {
    const loud = new GainNode(this.box, { gain: 0 });
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(gain, at + attack);
    loud.gain.exponentialRampToValueAtTime(0.0006, at + length);
    loud.connect(this.#place(pan, wet));
    return loud;
  }
  /** 左右の場所と、響きの量。同じ場所の音は、同じ部品を通す。1 音ごとに作ると、鳴り終わるまで全部が計算に残って、画面まで遅くなる */
  #place(pan: number, wet: number): AudioNode {
    const [side, deep] = [Math.round(pan * 10) / 10, Math.round(wet * 20) / 20];
    const key = `${side} ${deep}`;
    let place = this.#places.get(key);
    if (!place) {
      place = new StereoPannerNode(this.box, { pan: side });
      place.connect(this.#out);
      if (deep) place.connect(new GainNode(this.box, { gain: deep })).connect(this.#room);
      this.#places.set(key, place);
    }
    return place;
  }
  #osc(type: OscillatorType, from: number, to: number, at: number, length: number, into: AudioNode, glide = length, detune = 0) {
    const voice = new OscillatorNode(this.box, { type, frequency: from, detune });
    if (to !== from) { voice.frequency.setValueAtTime(from, at); voice.frequency.exponentialRampToValueAtTime(Math.max(18, to), at + glide); }
    voice.connect(into);
    voice.start(at);
    voice.stop(at + length + 0.03);
    return voice;
  }
  #hiss(at: number, length: number, into: AudioNode, type: BiquadFilterType, from: number, to = from, Q = 0.8) {
    const source = new AudioBufferSourceNode(this.box, { buffer: this.#noise, loop: true });
    const cut = new BiquadFilterNode(this.box, { type, frequency: from, Q });
    if (to !== from) { cut.frequency.setValueAtTime(from, at); cut.frequency.exponentialRampToValueAtTime(to, at + length); }
    source.connect(cut).connect(into);
    source.start(at, Math.random());
    source.stop(at + length + 0.03);
  }

  // ---- 太鼓 ----
  kick(power = 1, at = this.now) {
    this.#osc('sine', 190, 44, at, 0.34, this.#to(1.1 * power, at, 0.34, { wet: 0 }), 0.09);
    this.#hiss(at, 0.02, this.#to(0.35 * power, at, 0.02, { wet: 0 }), 'highpass', 2500);
  }
  clap(power = 1, at = this.now) {
    for (const late of [0, 0.011, 0.023]) this.#hiss(at + late, 0.16, this.#to(0.42 * power, at + late, late ? 0.16 : 0.03, { wet: 0.35 }), 'bandpass', 1700, 1500, 1.1);
  }
  hat(power = 1, at = this.now) { this.#hiss(at, 0.05, this.#to(0.16 * power, at, 0.05, { wet: 0, pan: 0.25 }), 'highpass', 8000); }

  // ---- 楽器 ----
  /** 少しずつずらしたのこぎり波を重ねた、厚い和音 */
  stab(notes: readonly number[], length = 0.5, gain = 0.13, at = this.now) {
    for (const note of notes) for (const [pan, cents] of [[-0.7, -14], [-0.25, -5], [0.25, 6], [0.7, 13]] as const) {
      const loud = this.#to(gain / 1.6, at, length, { wet: 0.4, pan });
      const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 9000, Q: 1.2 });
      cut.frequency.setValueAtTime(9000, at);
      cut.frequency.exponentialRampToValueAtTime(1100, at + length);
      cut.connect(loud);
      this.#osc('sawtooth', hertz(note), hertz(note), at, length, cut, length, cents);
    }
  }
  /** 澄んだ鐘。周波数を別の波で揺らして作る */
  bell(note: number, length = 0.5, gain = 0.2, at = this.now, pan = 0) {
    const base = hertz(note);
    const voice = new OscillatorNode(this.box, { frequency: base });
    const shake = new OscillatorNode(this.box, { frequency: Math.min(18_000, base * 3.5) });
    const depth = new GainNode(this.box, { gain: base * 2.6 });
    depth.gain.setValueAtTime(base * 2.6, at);
    depth.gain.exponentialRampToValueAtTime(1, at + length * 0.6);
    shake.connect(depth).connect(voice.frequency);
    voice.connect(this.#to(gain, at, length, { wet: 0.45, pan }));
    for (const one of [voice, shake]) { one.start(at); one.stop(at + length + 0.03); }
  }
  coin(at = this.now, pan = 0, gain = 0.28) { this.bell(14, 0.09, gain, at, pan); this.bell(19, 0.42, gain, at + 0.06, pan); }

  // ---- 効果音 ----
  /**
   * 牌を卓に打つ音。固い樹脂の牌は、角が当たる「カ」のすぐあとに、面が着く「チ」が来て、下の卓が「トン」と鳴る。
   * どれも 30 ミリ秒ほどで消える。音の高さを持たせると電子音に聞こえるので、雑音を狭い幅で鳴らすだけにする。
   */
  clack(power = 1, pan = 0, at = this.now) {
    const bend = 0.9 + Math.random() * 0.22;
    const settle = 0.011 + Math.random() * 0.009;
    const hit = (t: number, gain: number, [f, Q, length]: readonly [number, number, number]) => this.#hiss(t, length, this.#to(gain * power, t, length, { wet: 0.02, pan, attack: 0.0006 }), 'bandpass', f * bend, f * bend, Q);
    for (const [late, loud] of [[0, 1], [settle, 0.55]] as const) {
      hit(at + late, 4.2 * loud, [1450, 3.2, 0.024]);
      hit(at + late, 3.8 * loud, [2900, 4, 0.016]);
      hit(at + late, 1.9 * loud, [5200, 2.2, 0.008]);
    }
    // 卓のほうの音
    this.#hiss(at, 0.03, this.#to(1.5 * power, at, 0.03, { wet: 0.02, pan, attack: 0.001 }), 'bandpass', 330, 240, 1.2);
  }
  /** 牌をかき混ぜる音。たくさんの牌が、ばらばらに当たる */
  shuffle(length = 0.5, at = this.now) { for (let t = 0; t < length; t += 0.018 + Math.random() * 0.03) this.clack(0.16 + Math.random() * 0.3, Math.random() * 1.4 - 0.7, at + t); }
  /** 腹に来る衝撃。下がっていく低い音と、割れた音と、長い残響 */
  impact(power = 1, at = this.now) {
    this.#osc('sine', 130, 27, at, 1.25, this.#to(1.15 * power, at, 1.25, { wet: 0.1 }), 0.5);
    const dirty = new WaveShaperNode(this.box, { curve: Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 7)), oversample: '2x' });
    dirty.connect(this.#to(0.3 * power, at, 0.45, { wet: 0.5 }));
    this.#osc('triangle', 210, 38, at, 0.45, dirty, 0.2);
    this.#hiss(at, 1, this.#to(0.5 * power, at, 1, { wet: 0.9 }), 'lowpass', 7000, 180);
    this.#hiss(at, 1.6, this.#to(0.14 * power, at, 1.6, { wet: 0.8, pan: 0.3 }), 'highpass', 5200);
  }
  /**
   * キュイン。場面ごとに、鳴き方が決まっている。聞いただけで、何が起きたか分かるようにするため、使い回さない。
   * 太い音ではなく、2 から 3 kHz の細くて明るい音を、いちばん前に出す。最後に伸びるところまでの秒数を返す。
   */
  kyuin(kind: Kyuin, power = 1, at = this.now, up = 0, chirps = 2) {
    const tune = 2 ** (up / 12);
    const { land, wave, cries } = cry(kind, chirps);
    for (const { late, from, to, rise, length, gain = 0.35, sway, rate } of cries) {
      const voice = [at + late, from * tune, to * tune, rise, length, gain * power, sway, rate] as const;
      if (wave === '糸') this.#squeal(...voice); else this.#scream(...voice);
    }
    // 上に重なる、きらきらした余り
    for (const [late, note, pan] of [[0.14, 29, -0.6], [0.2, 33, 0.6], [0.26, 36, -0.3], [0.32, 41, 0.3]] as const) this.bell(note + up, 0.5, 0.07 * power, at + land + late, pan);
    return land;
  }
  /** 細い音が、from から to へ跳ね上がって、そのまま伸びる。sway は震えの深さ */
  #squeal(at: number, from: number, to: number, rise: number, length: number, gain: number, sway = 0, rate = 13) {
    const out = new GainNode(this.box, { gain: 0 });
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(gain, at + 0.004);
    out.gain.setValueAtTime(gain, at + Math.max(rise, length * 0.45));
    out.gain.exponentialRampToValueAtTime(0.0006, at + length);
    // 「ウ」から「イ」へ、口の形が変わるように、山を動かす
    const mouth = new BiquadFilterNode(this.box, { type: 'peaking', frequency: 1300, Q: 2.2, gain: 13 });
    mouth.frequency.setValueAtTime(1300, at);
    mouth.frequency.exponentialRampToValueAtTime(3300, at + rise);
    const thin = new BiquadFilterNode(this.box, { type: 'highpass', frequency: 700 });
    mouth.connect(thin).connect(out);
    for (const [type, times, loud, cents, pan] of [['sawtooth', 1, 0.34, -7, -0.5], ['sawtooth', 1, 0.34, 7, 0.5], ['sine', 1, 0.5, 0, 0], ['triangle', 2, 0.22, 3, 0]] as const) {
      const voice = new OscillatorNode(this.box, { type, frequency: from * times, detune: cents });
      voice.frequency.setValueAtTime(from * times, at);
      voice.frequency.exponentialRampToValueAtTime(to * times, at + rise);
      if (sway) {
        const shake = new OscillatorNode(this.box, { frequency: rate });
        const depth = new GainNode(this.box, { gain: 0 });
        depth.gain.setValueAtTime(0, at + rise);
        depth.gain.linearRampToValueAtTime(to * times * sway, at + rise + 0.12);
        shake.connect(depth).connect(voice.frequency);
        shake.start(at); shake.stop(at + length + 0.03);
      }
      voice.connect(new GainNode(this.box, { gain: loud })).connect(new StereoPannerNode(this.box, { pan })).connect(mouth);
      voice.start(at); voice.stop(at + length + 0.03);
    }
    out.connect(this.#out);
    out.connect(new GainNode(this.box, { gain: 0.28 })).connect(this.#room);
  }
  /** 叫び。一瞬で落ちてから、跳ね上がる。重ねて、歪ませて、真ん中の高さだけを残す */
  #scream(at: number, from: number, to: number, rise: number, length: number, gain: number, sway = 0, rate = 13) {
    const end = at + length;
    // 声の高さ。落ちるのは 16 ミリ秒。ここが「キュ」に聞こえる
    const voice = new AudioBufferSourceNode(this.box, { buffer: this.#crowd, loop: true });
    const pitch = voice.playbackRate;
    const drop = Math.min(0.016, rise * 0.3);
    pitch.setValueAtTime(Math.min(9000, from * 9) / CROWD, at);
    pitch.exponentialRampToValueAtTime(from / CROWD, at + drop);
    pitch.exponentialRampToValueAtTime(to / CROWD, at + rise);
    if (sway) {
      const shake = new OscillatorNode(this.box, { frequency: rate });
      const depth = new GainNode(this.box, { gain: 0 });
      depth.gain.setValueAtTime(0, at + Math.min(rise, 0.1));
      depth.gain.linearRampToValueAtTime((to * sway) / CROWD, at + rise + 0.1);
      shake.connect(depth).connect(pitch);
      shake.start(at); shake.stop(end + 0.03);
    }
    // 口。高さを追いかけて開く
    const mouth = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 1800, Q: 7 });
    mouth.frequency.setValueAtTime(Math.max(1400, from * 2), at);
    mouth.frequency.exponentialRampToValueAtTime(Math.min(7000, to * 2.3), at + rise);
    voice.connect(mouth);
    voice.start(at); voice.stop(end + 0.03);
    const tube = new WaveShaperNode(this.box, { curve: TUBE, oversample: '2x' });
    const low = new BiquadFilterNode(this.box, { type: 'highpass', frequency: 650, Q: 0.8 });
    const nose = new BiquadFilterNode(this.box, { type: 'peaking', frequency: 2600, Q: 0.9, gain: 5 });
    const high = new BiquadFilterNode(this.box, { type: 'highshelf', frequency: 6500, gain: -9 });
    const out = new GainNode(this.box, { gain: 0 });
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(gain * 0.62, at + 0.002);
    out.gain.setValueAtTime(gain * 0.62, at + Math.max(rise, length * 0.5));
    out.gain.exponentialRampToValueAtTime(0.0006, end);
    mouth.connect(tube).connect(low).connect(nose).connect(high).connect(out);
    out.connect(this.#out);
    // 長く伸びる声だけ、こだまを付ける
    out.connect(this.#sides);
    if (length > 0.6) out.connect(this.#echo);
    out.connect(new GainNode(this.box, { gain: 0.16 })).connect(this.#room);
  }
  /** ためる音。雑音と和音がせり上がって、太鼓がどんどん細かくなる */
  riser(length = 1.3, power = 1, at = this.now) {
    const swell = (gain: number, wet: number) => { const loud = new GainNode(this.box, { gain: 0 }); loud.gain.setValueAtTime(0.001, at); loud.gain.exponentialRampToValueAtTime(gain * power, at + length * 0.97); loud.gain.linearRampToValueAtTime(0, at + length); loud.connect(this.#out); loud.connect(new GainNode(this.box, { gain: wet })).connect(this.#room); return loud; };
    this.#hiss(at, length, swell(0.4, 0.5), 'bandpass', 300, 7500, 1.6);
    const chord = swell(0.14, 0.5);
    for (const note of [-12, -5, 0]) for (const cents of [-12, 12]) this.#osc('sawtooth', hertz(note), hertz(note + 24), at, length, chord, length, cents);
    for (let t = 0, gap = length / 6; t < length - 0.05; t += gap, gap = Math.max(0.035, gap * 0.82)) this.clap((0.25 + (0.7 * t) / length) * power, at + t);
  }
  heart(power = 1, at = this.now) { for (const [late, gain] of [[0, 1], [0.17, 0.7]] as const) this.#osc('sine', 92, 38, at + late, 0.28, this.#to(1.2 * gain * power, at + late, 0.28, { wet: 0.25 }), 0.12); }
  /** がっかり。音程がずり落ちる */
  fall(at = this.now) {
    for (const [i, note] of [-2, -3, -4, -5].entries()) {
      const t = at + i * 0.3;
      const long = i === 3 ? 1.1 : 0.28;
      for (const cents of [-16, 0, 16]) this.#osc('sawtooth', hertz(note - 12), hertz(note - 12 - (i === 3 ? 5 : 0.3)), t, long, this.#to(0.13, t, long, { wet: 0.4, attack: 0.03 }), long, cents);
    }
    this.impact(0.5, at + 0.9);
  }
  // ---- 満貫からの、確定の音 ----
  /** 電気が落ちる音。length 秒のあいだ、何も聞こえなくなる */
  cut(length = 1, at = this.now) {
    const { gain } = this.#out;
    // 短すぎると、戻す予約が、消す予約より先に来て、ずっと無音になる
    const back = at + Math.max(0.2, length);
    for (const type of ['square', 'sawtooth'] as const) this.#osc(type, 2400, 45, at, 0.12, this.#to(0.5, at, 0.12, { wet: 0, attack: 0.001 }), 0.1);
    this.#hiss(at, 0.06, this.#to(0.8, at, 0.06, { wet: 0, attack: 0.001 }), 'highpass', 3000);
    gain.setValueAtTime(1.5, at + 0.13);
    gain.linearRampToValueAtTime(0, at + 0.15);
    gain.setValueAtTime(0, back);
    gain.linearRampToValueAtTime(1.5, back + 0.01);
  }
  /** 鉄の玉が、じゃらじゃら出てくる */
  balls(length = 1, rate = 30, at = this.now) {
    // 玉は何百個も出るので、先に 1 本の音に混ぜておく
    const { sampleRate } = this.box;
    const buffer = this.box.createBuffer(2, Math.ceil((length + 0.05) * sampleRate), sampleRate);
    const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
    const noise = this.#noise.getChannelData(0);
    const one = Math.floor(0.035 * sampleRate);
    for (let t = 0; t < length; t += (0.4 + Math.random() * 1.2) / rate) {
      // 雑音を、せまい幅だけ通す
      const turn = (2 * Math.PI * (3600 + Math.random() * 5200)) / sampleRate;
      const narrow = Math.sin(turn) / 44;
      const side = ((Math.random() * 1.6 - 0.8 + 1) * Math.PI) / 4;
      const gain = 1.1 + Math.random() * 0.9;
      const [start, from] = [Math.floor(t * sampleRate), Math.floor(Math.random() * (noise.length - one))];
      let [x1, x2, y1, y2] = [0, 0, 0, 0];
      for (let i = 0; i < one; i++) {
        const x = noise[from + i]!;
        const y = (narrow * (x - x2) + 2 * Math.cos(turn) * y1 - (1 - narrow) * y2) / (1 + narrow);
        [x2, x1, y2, y1] = [x1, x, y1, y];
        const loud = y * gain * Math.min(1, i / (0.0008 * sampleRate)) * Math.exp((-7.3 * i) / one);
        left[start + i]! += loud * Math.cos(side);
        right[start + i]! += loud * Math.sin(side);
      }
    }
    const source = new AudioBufferSourceNode(this.box, { buffer });
    // 左右はもう混ぜてあるので、そのまま出す
    source.connect(this.#out);
    source.connect(new GainNode(this.box, { gain: 0.06 })).connect(this.#room);
    source.start(at);
  }
  /** 回る灯の、うなる音 */
  siren(length = 1, gain = 0.1, at = this.now) {
    const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 2600, Q: 2 });
    cut.connect(this.#to(gain, at, length, { wet: 0.3, attack: 0.05 }));
    const voice = new OscillatorNode(this.box, { type: 'sawtooth', frequency: 880 });
    const sway = new OscillatorNode(this.box, { type: 'triangle', frequency: 2.4 });
    sway.connect(new GainNode(this.box, { gain: 330 })).connect(voice.frequency);
    voice.connect(cut);
    for (const one of [voice, sway]) { one.start(at); one.stop(at + length + 0.03); }
  }
  /** きらきらと駆け上がって、降りてくる。鐘を、細かく、左右に散らして並べる */
  pearl(power = 1, at = this.now, up = 0) {
    const scale = [0, 2, 4, 7, 9];
    for (let i = 0; i < 44; i++) {
      const step = i < 24 ? i : 46 - i;
      const note = 3 + scale[step % 5]! + 12 * Math.floor(step / 5) + up;
      this.bell(Math.min(50, note), 0.55, 0.1 * power, at + i * 0.021, Math.sin(i * 1.7) * 0.9);
    }
    this.#hiss(at, 1.5, this.#to(0.2 * power, at, 1.5, { wet: 0.9, attack: 0.3 }), 'highpass', 6500);
  }
  /** シンバル */
  crash(power = 1, at = this.now) {
    for (const [f, pan] of [[5200, -0.5], [8200, 0.5]] as const) this.#hiss(at, 1.8, this.#to(0.34 * power, at, 1.8, { wet: 0.5, pan }), 'highpass', f);
  }
  /** ピロリロリロ。四角い波で、和音を細かく往復する */
  trill(notes: readonly number[], length: number, gain = 0.1, at = this.now) {
    for (let t = 0, i = 0; t < length; t += 0.034, i++) {
      const note = notes[i % notes.length]! + 12 * (Math.floor(i / notes.length) % 2);
      this.#osc('square', hertz(note), hertz(note), at + t, 0.05, this.#to(gain, at + t, 0.05, { wet: 0.18, pan: i % 2 ? 0.55 : -0.55, attack: 0.002 }));
    }
  }
  /** 地面が抜けるような、長くて低い音 */
  drop(power = 1, at = this.now) {
    this.#osc('sine', 165, 24, at, 2.2, this.#to(1.25 * power, at, 2.2, { wet: 0.12 }), 1.5);
    this.#osc('triangle', 82, 31, at, 1.4, this.#to(0.5 * power, at, 1.4, { wet: 0.2 }), 1);
  }
  // ---- 役満の音 ----
  /** 大太鼓。皮が鳴って、胴が残る */
  taiko(power = 1, note = 0, at = this.now) {
    const tune = 2 ** (note / 12);
    this.#osc('sine', 150 * tune, 58 * tune, at, 0.8, this.#to(power, at, 0.8, { wet: 0.35 }), 0.16);
    this.#osc('triangle', 96 * tune, 52 * tune, at, 0.4, this.#to(0.4 * power, at, 0.4, { wet: 0.2 }), 0.1);
    this.#hiss(at, 0.07, this.#to(0.5 * power, at, 0.07, { wet: 0.3 }), 'bandpass', 900, 400, 1);
  }
  /** 銅鑼。割り切れない高さを重ねて、長く残す */
  gong(power = 1, at = this.now) {
    for (const [i, times] of [1, 1.47, 2.09, 2.56, 3.39, 4.08, 5.43].entries()) this.#osc('sine', 98 * times, 96 * times, at, 4.2 - i * 0.4, this.#to((0.26 * power) / (1 + i * 0.35), at, 4.2 - i * 0.4, { wet: 0.6, pan: i % 2 ? 0.4 : -0.4, attack: 0.01 + i * 0.03 }), 4);
    this.#hiss(at, 2.4, this.#to(0.12 * power, at, 2.4, { wet: 0.7, attack: 0.25 }), 'bandpass', 2600, 900, 0.8);
  }
  /** 風。ふくらんで、細くなる */
  wind(length = 2, power = 1, pan = 0, at = this.now) {
    for (const [from, to, side] of [[260, 900, -0.5], [520, 1500, 0.5]] as const) {
      this.#hiss(at, length / 2, this.#to(0.34 * power, at, length, { wet: 0.5, pan: pan || side, attack: length * 0.45 }), 'bandpass', from, to, 2.4);
      this.#hiss(at + length / 2, length / 2, this.#to(0.3 * power, at + length * 0.45, length * 0.55, { wet: 0.5, pan: pan || side, attack: length * 0.05 }), 'bandpass', to, from, 2.4);
    }
  }
  /** 刃や筆が、空気を切る音 */
  slash(power = 1, at = this.now, length = 0.5, pan = 0) {
    this.#hiss(at, length, this.#to(0.9 * power, at, length, { wet: 0.6, attack: 0.02, pan }), 'bandpass', 9000, 900, 1.2);
    if (power > 0.9) for (const [note, side] of [[38, -0.4], [43.3, 0.4], [47.7, 0]] as const) this.#osc('sine', hertz(note), hertz(note), at, 1.5, this.#to(0.06 * power, at, 1.5, { wet: 0.8, pan: side }));
  }
  /** 遠くで大勢が歌う声。「ア」の口の形に、山を 2 つ作る */
  voices(notes: readonly number[], length = 2, gain = 0.15, at = this.now) {
    const loud = this.#to(gain * 2.4, at, length, { wet: 0.9, attack: length * 0.28 });
    for (const [frequency, part] of [[760, 1], [1180, 0.6], [2700, 0.22]] as const) {
      const mouth = new BiquadFilterNode(this.box, { type: 'bandpass', frequency, Q: 4 });
      mouth.connect(new GainNode(this.box, { gain: part })).connect(loud);
      for (const note of notes) for (const cents of [-11, 9]) this.#osc('sawtooth', hertz(note), hertz(note), at, length, mouth, length, cents);
    }
  }
  /** 竜の声。低くうなってから、せり上がる */
  roar(power = 1, up = 0, at = this.now) {
    const tune = 2 ** (up / 12);
    const throat = new BiquadFilterNode(this.box, { type: 'bandpass', frequency: 420 * tune, Q: 1.4 });
    throat.frequency.setValueAtTime(420 * tune, at);
    throat.frequency.exponentialRampToValueAtTime(1500 * tune, at + 0.5);
    throat.frequency.exponentialRampToValueAtTime(350 * tune, at + 1.2);
    throat.connect(this.#to(0.8 * power, at, 1.25, { wet: 0.6, attack: 0.14 }));
    for (const cents of [-30, 0, 34]) this.#osc('sawtooth', 62 * tune, 118 * tune, at, 1.2, throat, 0.55, cents);
    this.#hiss(at, 1.2, throat, 'lowpass', 900, 2200);
  }
  /** 箏。はじいた瞬間だけ明るい */
  pluck(note: number, gain = 0.3, at = this.now, pan = 0) {
    const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 7000, Q: 1 });
    cut.frequency.setValueAtTime(7000, at);
    cut.frequency.exponentialRampToValueAtTime(700, at + 0.5);
    cut.connect(this.#to(gain, at, 1.1, { wet: 0.4, pan, attack: 0.002 }));
    this.#osc('sawtooth', hertz(note) * 1.012, hertz(note), at, 1.1, cut, 0.05);
    this.#osc('triangle', hertz(note + 12), hertz(note + 12), at, 0.5, cut);
  }
  /** 竹を打つ、乾いた音 */
  knock(power = 1, note = 0, at = this.now, pan = 0) {
    const f = 620 * 2 ** (note / 12);
    this.#osc('sine', f * 1.15, f, at, 0.13, this.#to(0.5 * power, at, 0.13, { wet: 0.5, pan, attack: 0.001 }), 0.02);
    this.#hiss(at, 0.05, this.#to(1.1 * power, at, 0.05, { wet: 0.4, pan, attack: 0.001 }), 'bandpass', f * 2.7, f * 2.7, 9);
  }
  /** 重い扉が、きしむ音 */
  creak(length = 2, at = this.now) {
    const wood = new BiquadFilterNode(this.box, { type: 'bandpass', frequency: 620, Q: 5 });
    wood.frequency.setValueAtTime(620, at);
    wood.frequency.linearRampToValueAtTime(980, at + length);
    wood.connect(this.#to(0.5, at, length, { wet: 0.5, attack: 0.2 }));
    this.#osc('sawtooth', 23, 41, at, length, wood);
    this.#osc('sawtooth', 31, 27, at, length, wood);
    this.rumble(length, 0.5, at);
  }
  /** 地鳴り */
  rumble(length = 2, power = 1, at = this.now) {
    this.#hiss(at, length, this.#to(1.3 * power, at, length, { wet: 0.2, attack: length * 0.3 }), 'lowpass', 90, 170, 1.5);
    this.#osc('triangle', 38, 31, at, length, this.#to(0.5 * power, at, length, { wet: 0.1, attack: length * 0.3 }));
  }
  /**
   * 確定。キュイーンをいちばん前に出して、伸びたところで全部が鳴りだす。level は 0（満貫）から 4（役満）。
   * 前から順に: キュイン、衝撃とシンバル、きらきら、走る低音と太鼓、上がっていく和音、ピロリロ、玉、灯。
   */
  jackpot(level: number, length: number, at = this.now) {
    this.clap(0.9, at);
    // 鳴き方によって、伸びるところまでの長さが違う。衝撃は、そこに合わせる
    this.kyuin('当たり', 1.35, at, 0, 3 + level);
    const land = landOf(level);
    this.impact(0.9 + level * 0.1, at + land);
    this.drop(0.8 + level * 0.1, at + land);
    this.crash(1, at + land);
    this.pearl(1, at + land + 0.08, level);
    for (let t = land + 1.25, i = 1; t < length - 0.7; t += 1.35, i++) { this.kyuin('余韻', 1.15, at + t, i * 2, 3); this.pearl(0.8, at + t + 0.4, i * 2); this.crash(0.7, at + t + 0.38); }
    const beat = 60 / 176;
    for (let t = land, i = 0; t < length - 0.15; t += beat / 2, i++) {
      const up = Math.floor(i / 4) * 2;
      const now = at + t;
      // 低音は 8 分で走る。太鼓は 4 つ打ちで、裏にシンバル
      this.#osc('sawtooth', hertz(-21 + up), hertz(-21 + up), now, beat * 0.45, this.#to(0.3, now, beat * 0.45, { wet: 0 }));
      if (i % 2) this.hat(1.6, now); else this.kick(0.95, now);
      if (i % 4 === 2) this.clap(0.7, now);
      if (i % 4 === 0) { this.stab([-9, 3, 7, 10, 15].map((note) => note + up), beat * 1.7, 0.1, now); this.trill([15, 19, 22, 27].map((note) => note + up), beat * 1.8, 0.045 + level * 0.006, now); }
    }
    this.balls(length, 18 + level * 12, at + land);
    if (level) this.siren(length - land, 0.04 + level * 0.008, at + land);
  }
  /**
   * 点を数え終わったときの、高さごとの音。step は 0（満貫）から 4（役満）。上がるたびに、高くなって、楽器が増えて、長くなる。
   * 0 から順に: 衝撃と和音とキュイン、きらきらとシンバル、地響きと太鼓の連打、サイレンと駆け上がる和音、全部。
   */
  promote(step: number, length: number, at = this.now) {
    const up = step * 3;
    this.impact(0.85 + step * 0.12, at);
    this.clap(1 + step * 0.15, at);
    this.kyuin('昇格', 1 + step * 0.1, at + 0.03, up, 2 + step * 2);
    this.stab([-12, 0, 4, 7, 12].map((note) => note + up), 0.6 + step * 0.3, 0.15, at);
    if (step > 0) { this.pearl(0.7 + step * 0.12, at + 0.12, up); this.crash(0.7 + step * 0.12, at); }
    if (step > 1) { this.drop(0.7 + step * 0.1, at); for (let t = 0.3, n = 0; t < length - 0.1; t += 0.11, n++) { this.kick(0.7, at + t); if (n % 2) this.clap(0.45, at + t); } }
    if (step > 1) this.trill([15, 19, 22, 27].map((note) => note + up), length * 0.8, 0.045 + step * 0.008, at + 0.2);
    if (step > 2) { this.siren(length, 0.07, at); for (let n = 1; n < 4; n++) this.stab([-12, 0, 4, 7, 12].map((note) => note + up + n * 2), 0.4, 0.13, at + n * length * 0.22); }
    if (step > 3) { this.kyuin('昇格', 1.3, at + length * 0.5, up + 5, 8); this.balls(length, 60, at); }
  }
  /** 光線。ためて、撃って、うなりながら伸びる。fire 秒後に撃つ */
  beam(fire = 0.6, length = 0.9, at = this.now) {
    const t = at + fire;
    this.#osc('sawtooth', 160, 1900, at + 0.1, fire - 0.1, this.#to(0.16, at + 0.1, fire + 0.2, { wet: 0.3, attack: fire * 0.8 }), fire - 0.1);
    this.#osc('sine', 320, 3400, at + 0.1, fire - 0.1, this.#to(0.14, at + 0.1, fire + 0.2, { wet: 0.4, attack: fire * 0.8 }), fire - 0.1);
    const dirty = new WaveShaperNode(this.box, { curve: Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 6)), oversample: '2x' });
    dirty.connect(this.#to(0.5, t, length, { wet: 0.4, attack: 0.004 }));
    for (const [from, to] of [[2600, 190], [2640, 97], [1300, 143]] as const) this.#osc('sawtooth', from, to, t, length, dirty, 0.22);
    this.#hiss(t, length, this.#to(0.6, t, length, { wet: 0.5 }), 'bandpass', 5200, 900, 0.7);
    this.impact(1, t);
  }
  /** あがり牌の音。見えているものの音だけを鳴らす。n は牌の数。speed は進む速さ */
  prize(scene: string, n: number, speed = 1, at = this.now) {
    const late = (seconds: number) => at + seconds / speed;
    switch (scene) {
      case '發': this.rumble(1.2 / speed, 1, late(0.25)); this.slash(0.8, late(0.6), 0.9 / speed); break;
      case '白': this.voices([3, 7, 10, 15], 1.3 / speed, 0.16, late(0.2)); this.bell(27, 1.1, 0.1, late(0.3)); break;
      case '東': this.gong(0.9, late(0.25)); this.voices([-9, -2, 3], 1.2 / speed, 0.12, late(0.3)); break;
      case '南': this.wind(1.3 / speed, 1.2, 0, late(0.1)); for (let i = 0; i < 16; i++) this.knock(0.25 + Math.random() * 0.3, 12 + Math.random() * 12, late(0.3 + Math.random()), Math.random() * 1.6 - 0.8); break;
      case '西': this.wind(1.3 / speed, 0.9, 0, late(0.1)); for (const [i, note] of [12, 10, 7, 5, 3].entries()) this.pluck(note, 0.3, late(0.3 + i * 0.13), i * 0.3 - 0.6); break;
      case '北': this.wind(1.4 / speed, 1.5, 0, at); for (let i = 0; i < 7; i++) this.bell(30 + i * 2, 0.5, 0.07, late(0.5 + i * 0.05), i * 0.25 - 0.75); break;
      case '一萬': for (let i = 0; i < 4; i++) this.taiko(1.2, i % 2 ? 3 : 0, late(0.3 + i * 0.32)); break;
      case '一筒': for (let i = 0; i < 9; i++) this.knock(0.7, i % 2 ? 5 : 0, late(0.25 + i * 0.13), i % 2 ? 0.5 : -0.5); this.creak(1 / speed, late(0.2)); break;
      case '一索': for (let i = 0; i < 9; i++) this.pluck([3, 5, 8, 10, 15][i % 5]! + 12 * Math.floor(i / 5), 0.26, late(0.25 + i * 0.07), i * 0.2 - 0.8); break;
      case '赤五': for (let i = 0; i < 5; i++) this.slash(0.55, late(0.2 + i * 0.14), 0.16); this.stab([3, 7, 10, 15], 0.6, 0.12, late(0.95)); break;
      case '萬子': for (let i = 0; i < n; i++) this.slash(0.4, late(0.18 + i * 0.05), 0.14); this.taiko(1.1, 0, late(0.3)); this.taiko(1.2, 3, late(0.7)); break;
      case '筒子': for (let i = 0; i < n; i++) this.coin(late(0.15 + i * 0.05), i * 0.2 - 0.8, 0.14); this.wind(0.8 / speed, 0.8, 0, late(0.8)); break;
      case '索子': for (let i = 0; i < n; i++) this.knock(0.9, i * 2, late(0.2 + Math.abs(i - (n - 1) / 2) * 0.06), i * 0.2 - 0.8); this.rumble(0.7 / speed, 0.7, late(0.1)); break;
    }
  }
  /** 同時のあがり。ダブロンは、左右から 2 つ走ってきて、ぶつかる。三家和は、太鼓が 3 つ回ってきて、銅鑼が鳴り、吸い込まれて消える */
  together(count: number, speed = 1, at = this.now) {
    const late = (seconds: number) => at + seconds / speed;
    if (count < 3) {
      for (const pan of [-0.9, 0.9]) { this.#osc('sawtooth', pan < 0 ? 180 : 240, pan < 0 ? 1500 : 2000, at, 0.42, this.#to(0.2, at, 0.42, { wet: 0.4, pan, attack: 0.3 })); this.#hiss(at, 0.42, this.#to(0.5, at, 0.42, { wet: 0.4, pan, attack: 0.3 }), 'bandpass', 700, 6000, 1.4); }
      // ドドン
      for (const beat of [0.4, 0.56]) { this.impact(1.1, late(beat)); this.taiko(1.2, beat > 0.5 ? 0 : 4, late(beat)); }
      this.crash(1, late(0.56));
      for (const pan of [-0.6, 0.6]) this.slash(0.8, late(1.2), 0.35, pan);
      this.stab([-12, 0, 7, 12], 1, 0.15, late(1.2));
      return;
    }
    for (const [i, pan] of [-0.8, 0.8, 0, -0.8, 0.8, 0].entries()) { this.taiko(0.8 + i * 0.09, i * 2, late(i * 0.22)); this.slash(0.4 + i * 0.07, late(i * 0.22), 0.2, pan); }
    this.impact(1.3, late(1.35)); this.gong(1.1, late(1.35)); this.drop(0.9, late(1.35));
    this.#hiss(late(1.95), 0.5 / speed, this.#to(0.6, late(1.95), 0.5 / speed, { wet: 0.5, attack: 0.4 / speed }), 'bandpass', 5200, 260, 1.2);
    this.taiko(1.3, -5, late(2.45)); this.stab([-17, -5, -2, 3], 1.1, 0.13, late(2.45));
  }
  boom(at = this.now, pan = 0) {
    this.#osc('sine', 110, 30, at, 0.6, this.#to(0.6, at, 0.6, { wet: 0.5, pan }), 0.25);
    this.#hiss(at, 0.5, this.#to(0.3, at, 0.5, { wet: 0.8, pan }), 'lowpass', 3000, 240);
    for (let i = 0; i < 9; i++) { const t = at + 0.12 + Math.random() * 0.5; this.#hiss(t, 0.02, this.#to(0.13, t, 0.02, { wet: 0.4, pan: pan + (Math.random() - 0.5) * 0.6 }), 'highpass', 4500); }
  }

  // ---- 演出の効果音 ----
  #shelve(name: Effect, way: number, wave: Float32Array<ArrayBuffer>) {
    const buffer = this.box.createBuffer(1, wave.length, RATE);
    buffer.copyToChannel(wave, 0);
    this.#baked.set(`${name} ${way}`, buffer);
    return buffer;
  }
  /** effects.ts の音を鳴らす。way を決めなければ、前と違うものを順に選ぶ */
  fx(name: Effect, gain = 0.5, at = this.now, { way, pan = 0 }: { way?: number | undefined; pan?: number | undefined } = {}) {
    const { ways } = EFFECTS[name];
    const turn = way ?? this.#turns.get(name) ?? Math.floor(Math.random() * ways);
    const buffer = this.#baked.get(`${name} ${turn}`) ?? this.#shelve(name, turn, bake(name, turn));
    // 順番が決まっている音も、次に鳴るのは、たいてい 1 つ先
    const next = (turn + 1) % ways;
    if (way === undefined) this.#turns.set(name, next);
    if (this.#kiln && !this.#baked.has(`${name} ${next}`)) this.#kiln.postMessage({ name, way: next });
    const source = new AudioBufferSourceNode(this.box, { buffer });
    const loud = new GainNode(this.box, { gain });
    source.connect(loud).connect(this.#place(pan, 0.15));
    source.onended = () => loud.disconnect();
    source.start(at);
  }
  /** 卓の中の演出に合わせて鳴らす。speed は進む速さ */
  act(name: string, beat: Beat, speed = 1, at = this.now) { for (const cue of cuesOf(name, beat)) this.fx(cue.name, cue.gain, at + cue.at / speed, cue); }

  // ---- 曲 ----
  /**
   * 結果を見ているあいだ、ずっと流れる曲。level は手の高さ（0 から 6）で、高いほど、楽器が多い。
   * -1 なら流局の曲。null で、すっと消える。
   */
  song(level: number | null) { if (level === null) this.#music.stop('win', 'draw'); else this.#music.play(level < 0 ? 'draw' : 'win', Math.min(6, Math.max(0, level))); }
  /** 立直のあいだ鳴り続ける曲。heat は 1 から 4。0 で、すっと消える */
  groove(heat: number) { if (heat) this.#music.play('reach', Math.min(4, heat)); else this.#music.stop('reach'); }
}
