// 効果音と曲。録音は 1 つも使わず、波を重ねて、その場で作る。
// どの音も「いつ鳴らすか」を受け取るので、拍に合わせて並べられる。

/** 440 Hz から半音でいくつ離れているか */
const hertz = (note: number) => 440 * 2 ** (note / 12);
const STEP = 60 / 156 / 4; // 156 拍の、16 分音符 1 つ
// 勝ちの曲。ハ長調で書いて、鳴らすときに高さを決める。1 行が 1 小節
const TUNE = 60 / 166 / 4;
/** 根っこの音と、和音 */
const CHORDS = [[5, 9, 12, 17], [7, 11, 14, 19], [4, 7, 11, 16], [9, 12, 16, 21], [5, 9, 12, 17], [7, 11, 14, 19], [0, 12, 16, 19], [0, 11, 14, 19]] as const;
/** 旋律。[16 分でいくつめから, いくつ分, 高さ] */
const TUNES: readonly (readonly [from: number, long: number, note: number])[][] = [
  [[0, 3, 12], [3, 3, 11], [6, 2, 9], [8, 4, 16], [12, 2, 14], [14, 2, 12]],
  [[0, 3, 14], [3, 3, 12], [6, 2, 11], [8, 6, 7], [14, 2, 9]],
  [[0, 3, 11], [3, 3, 12], [6, 2, 14], [8, 4, 16], [12, 2, 11], [14, 2, 7]],
  [[0, 6, 12], [6, 2, 9], [8, 2, 12], [10, 2, 14], [12, 4, 16]],
  [[0, 3, 17], [3, 3, 16], [6, 2, 14], [8, 4, 12], [12, 2, 14], [14, 2, 16]],
  [[0, 3, 19], [3, 3, 17], [6, 2, 16], [8, 4, 14], [12, 4, 11]],
  [[0, 3, 12], [3, 3, 16], [6, 6, 19], [12, 2, 21], [14, 2, 19]],
  [[0, 8, 24], [8, 2, 19], [10, 2, 16], [12, 2, 14], [14, 2, 11]],
];

export class Sound {
  readonly box: BaseAudioContext;
  #out: GainNode;
  #room: GainNode;
  #noise: AudioBuffer;
  #loop = 0;
  #next = 0;
  #beat = 0;
  /** 曲の激しさ。0 なら鳴らない */
  #heat = 0;
  #music: GainNode;
  #band = 0;
  #stage: GainNode | null = null;
  #level: number | null = null;

  constructor(box: BaseAudioContext) {
    this.box = box;
    // 重ねても割れないように、最後でまとめて押さえる
    const limit = new DynamicsCompressorNode(box, { threshold: -9, knee: 4, ratio: 16, attack: 0.002, release: 0.12 });
    this.#out = new GainNode(box, { gain: 1.5 });
    // それでも飛び出した山は、角を丸めて 1 の中に収める
    const soft = new WaveShaperNode(box, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i - 512) / 512 * 1.25) * 0.97) });
    this.#out.connect(limit).connect(soft).connect(box.destination);
    this.#music = new GainNode(box, { gain: 0.5 });
    this.#music.connect(this.#out);
    const length = Math.ceil(box.sampleRate * 2);
    this.#noise = box.createBuffer(1, length, box.sampleRate);
    const data = this.#noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    // 広い部屋の響き。左右で違う雑音にすると、広がって聞こえる
    const hall = box.createBuffer(2, Math.ceil(box.sampleRate * 2.2), box.sampleRate);
    for (const side of [0, 1]) { const wave = hall.getChannelData(side); for (let i = 0; i < wave.length; i++) wave[i] = (Math.random() * 2 - 1) * (1 - i / wave.length) ** 3.2; }
    this.#room = new GainNode(box, { gain: 1.3 });
    this.#room.connect(new ConvolverNode(box, { buffer: hall })).connect(this.#out);
  }
  get now() { return this.box.currentTime + 0.005; }

  /** 出口。wet は響きの量、pan は左右 */
  #to(gain: number, at: number, length: number, { wet = 0.3, pan = 0, attack = 0.003, into = this.#out }: { wet?: number; pan?: number; attack?: number; into?: AudioNode } = {}): GainNode {
    const loud = new GainNode(this.box, { gain: 0 });
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(gain, at + attack);
    loud.gain.exponentialRampToValueAtTime(0.0006, at + length);
    const place = new StereoPannerNode(this.box, { pan });
    loud.connect(place).connect(into);
    if (wet) place.connect(new GainNode(this.box, { gain: wet })).connect(this.#room);
    return loud;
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
  kick(power = 1, at = this.now, into: AudioNode = this.#out) {
    this.#osc('sine', 190, 44, at, 0.34, this.#to(1.1 * power, at, 0.34, { wet: 0, into }), 0.09);
    this.#hiss(at, 0.02, this.#to(0.35 * power, at, 0.02, { wet: 0, into }), 'highpass', 2500);
  }
  clap(power = 1, at = this.now, into: AudioNode = this.#out) {
    for (const late of [0, 0.011, 0.023]) this.#hiss(at + late, 0.16, this.#to(0.42 * power, at + late, late ? 0.16 : 0.03, { wet: 0.35, into }), 'bandpass', 1700, 1500, 1.1);
  }
  hat(power = 1, at = this.now, into: AudioNode = this.#out) { this.#hiss(at, 0.05, this.#to(0.16 * power, at, 0.05, { wet: 0, pan: 0.25, into }), 'highpass', 8000); }

  // ---- 楽器 ----
  /** 少しずつずらしたのこぎり波を重ねた、厚い和音 */
  stab(notes: readonly number[], length = 0.5, gain = 0.13, at = this.now, into: AudioNode = this.#out) {
    for (const note of notes) for (const [pan, cents] of [[-0.7, -14], [-0.25, -5], [0.25, 6], [0.7, 13]] as const) {
      const loud = this.#to(gain / 1.6, at, length, { wet: 0.4, pan, into });
      const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 9000, Q: 1.2 });
      cut.frequency.setValueAtTime(9000, at);
      cut.frequency.exponentialRampToValueAtTime(1100, at + length);
      cut.connect(loud);
      this.#osc('sawtooth', hertz(note), hertz(note), at, length, cut, length, cents);
    }
  }
  /** 澄んだ鐘。周波数を別の波で揺らして作る */
  bell(note: number, length = 0.5, gain = 0.2, at = this.now, pan = 0, into: AudioNode = this.#out) {
    const base = hertz(note);
    const voice = new OscillatorNode(this.box, { frequency: base });
    const shake = new OscillatorNode(this.box, { frequency: Math.min(18_000, base * 3.5) });
    const depth = new GainNode(this.box, { gain: base * 2.6 });
    depth.gain.setValueAtTime(base * 2.6, at);
    depth.gain.exponentialRampToValueAtTime(1, at + length * 0.6);
    shake.connect(depth).connect(voice.frequency);
    voice.connect(this.#to(gain, at, length, { wet: 0.45, pan, into }));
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
   * キュキュキュイーン。短く跳ね上がる「キュ」を chirps 回つないで、最後に一気に駆け上がって、震えながら残る。
   * 太い音ではなく、2 から 3 kHz の細くて明るい音を、いちばん前に出す。
   */
  kyuin(power = 1, at = this.now, up = 0, chirps = 2) {
    const tune = 2 ** (up / 12);
    for (let i = 0; i < chirps; i++) this.#squeal(at + i * 0.088, 560 * tune * 1.06 ** i, 1750 * tune * 1.06 ** i, 0.055, 0.078, 0.34 * power);
    const t = at + chirps * 0.088;
    this.#squeal(t, 640 * tune, 2750 * tune, 0.13, 1.05, 0.36 * power, 0.03);
    // 上に重なる、きらきらした余り
    for (const [late, note, pan] of [[0.14, 29, -0.6], [0.2, 33, 0.6], [0.26, 36, -0.3], [0.32, 41, 0.3]] as const) this.bell(note + up, 0.5, 0.07 * power, t + late, pan);
  }
  /** 細い音が、from から to へ跳ね上がって、そのまま伸びる。sway は震えの深さ */
  #squeal(at: number, from: number, to: number, rise: number, length: number, gain: number, sway = 0) {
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
        const shake = new OscillatorNode(this.box, { frequency: 13 });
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
    for (const type of ['square', 'sawtooth'] as const) this.#osc(type, 2400, 45, at, 0.12, this.#to(0.5, at, 0.12, { wet: 0, attack: 0.001 }), 0.1);
    this.#hiss(at, 0.06, this.#to(0.8, at, 0.06, { wet: 0, attack: 0.001 }), 'highpass', 3000);
    gain.setValueAtTime(1.5, at + 0.13);
    gain.linearRampToValueAtTime(0, at + 0.15);
    gain.setValueAtTime(0, at + length);
    gain.linearRampToValueAtTime(1.5, at + length + 0.01);
  }
  /** 鉄の玉が、じゃらじゃら出てくる */
  balls(length = 1, rate = 30, at = this.now) {
    for (let t = 0; t < length; t += (0.4 + Math.random() * 1.2) / rate) {
      const f = 3600 + Math.random() * 5200;
      this.#hiss(at + t, 0.035, this.#to(0.9 + Math.random() * 0.8, at + t, 0.035, { wet: 0.06, pan: Math.random() * 1.6 - 0.8, attack: 0.0008 }), 'bandpass', f, f, 22);
    }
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
  crash(power = 1, at = this.now, into: AudioNode = this.#out) {
    for (const [f, pan] of [[5200, -0.5], [8200, 0.5]] as const) this.#hiss(at, 1.8, this.#to(0.34 * power, at, 1.8, { wet: 0.5, pan, into }), 'highpass', f);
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
  slash(power = 1, at = this.now, length = 0.5) {
    this.#hiss(at, length, this.#to(0.9 * power, at, length, { wet: 0.6, attack: 0.02 }), 'bandpass', 9000, 900, 1.2);
    if (power > 0.9) for (const [note, pan] of [[38, -0.4], [43.3, 0.4], [47.7, 0]] as const) this.#osc('sine', hertz(note), hertz(note), at, 1.5, this.#to(0.06 * power, at, 1.5, { wet: 0.8, pan }));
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
    const chirps = 3 + level;
    const land = chirps * 0.088 + 0.12;
    this.clap(0.9, at);
    this.kyuin(1.35, at, 0, chirps);
    this.impact(0.9 + level * 0.1, at + land);
    this.drop(0.8 + level * 0.1, at + land);
    this.crash(1, at + land);
    this.pearl(1, at + land + 0.08, level);
    for (let t = land + 1.25, i = 1; t < length - 0.7; t += 1.35, i++) { this.kyuin(1.15, at + t, i * 2, 3); this.pearl(0.8, at + t + 0.4, i * 2); this.crash(0.7, at + t + 0.38); }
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
   * 満貫、跳満、倍満と、段が上がる音。step は 0（満貫）から 4（役満）。上がるたびに、高くなって、楽器が増えて、長くなる。
   * 0 から順に: 衝撃と和音とキュイン、きらきらとシンバル、地響きと太鼓の連打、サイレンと駆け上がる和音、全部。
   */
  promote(step: number, length: number, at = this.now) {
    const up = step * 3;
    this.impact(0.85 + step * 0.12, at);
    this.clap(1 + step * 0.15, at);
    this.kyuin(1 + step * 0.1, at + 0.03, up, 2 + step * 2);
    this.stab([-12, 0, 4, 7, 12].map((note) => note + up), 0.6 + step * 0.3, 0.15, at);
    if (step > 0) { this.pearl(0.7 + step * 0.12, at + 0.12, up); this.crash(0.7 + step * 0.12, at); }
    if (step > 1) { this.drop(0.7 + step * 0.1, at); for (let t = 0.3, n = 0; t < length - 0.1; t += 0.11, n++) { this.kick(0.7, at + t); if (n % 2) this.clap(0.45, at + t); } }
    if (step > 1) this.trill([15, 19, 22, 27].map((note) => note + up), length * 0.8, 0.045 + step * 0.008, at + 0.2);
    if (step > 2) { this.siren(length, 0.07, at); for (let n = 1; n < 4; n++) this.stab([-12, 0, 4, 7, 12].map((note) => note + up + n * 2), 0.4, 0.13, at + n * length * 0.22); }
    if (step > 3) { this.kyuin(1.3, at + length * 0.5, up + 5, 8); this.balls(length, 60, at); }
  }
  boom(at = this.now, pan = 0) {
    this.#osc('sine', 110, 30, at, 0.6, this.#to(0.6, at, 0.6, { wet: 0.5, pan }), 0.25);
    this.#hiss(at, 0.5, this.#to(0.3, at, 0.5, { wet: 0.8, pan }), 'lowpass', 3000, 240);
    for (let i = 0; i < 9; i++) { const t = at + 0.12 + Math.random() * 0.5; this.#hiss(t, 0.02, this.#to(0.13, t, 0.02, { wet: 0.4, pan: pan + (Math.random() - 0.5) * 0.6 }), 'highpass', 4500); }
  }

  // ---- 1 局が終わったあとの曲 ----
  /**
   * 結果を見ているあいだ、ずっと流れる。あがったら勝ちの曲、流れたら、ゆっくりした曲。
   * level は手の高さ（0 から 6）で、高いほど、高い調で、楽器が多い。-1 なら流局の曲。null で、すっと消える。
   */
  song(level: number | null) {
    if (level === this.#level) return;
    const now = this.box.currentTime;
    clearInterval(this.#band);
    this.#band = 0;
    // 前の曲は、自分の出口ごと小さくして捨てる。次の曲とは混ざらない
    const old = this.#stage;
    if (old) { old.gain.cancelScheduledValues(now); old.gain.setTargetAtTime(0, now, 0.16); window.setTimeout(() => old.disconnect(), 1500); }
    this.#stage = null;
    this.#level = level;
    if (level === null) return;
    const stage = this.#stage = new GainNode(this.box, { gain: level < 0 ? 0.75 : 0.62 + Math.min(6, level) * 0.04 });
    stage.connect(this.#out);
    let [beat, next] = [0, this.now + 0.03];
    const play = () => {
      if (next < this.box.currentTime) next = this.now;
      while (next < this.box.currentTime + 0.3) { if (level < 0) { this.calm(beat++, next, stage); next += 60 / 84 / 4; } else { this.victory(beat++, next, level, stage); next += TUNE; } }
    };
    play();
    this.#band = window.setInterval(play, 70);
  }

  /** 歌う音。3 つの波を少しずつずらして重ね、遅れて震えさせる */
  #sing(note: number, at: number, length: number, gain: number, into: AudioNode) {
    const loud = this.#to(gain, at, length + 0.12, { wet: 0.34, attack: 0.008, into });
    // 伸ばしているあいだは、小さくしない
    loud.gain.cancelScheduledValues(at);
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(gain, at + 0.008);
    loud.gain.setTargetAtTime(gain * 0.72, at + 0.03, 0.08);
    loud.gain.setTargetAtTime(0, at + length * 0.94, 0.03);
    const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 7200, Q: 1.4 });
    cut.frequency.setValueAtTime(7200, at);
    cut.frequency.exponentialRampToValueAtTime(3400, at + length);
    cut.connect(loud);
    for (const [type, down, cents, part] of [['sawtooth', 0, -9, 0.5], ['sawtooth', 0, 9, 0.5], ['square', 12, 0, 0.32]] as const) {
      const voice = new OscillatorNode(this.box, { type, frequency: hertz(note - down), detune: cents });
      if (length > 0.3) {
        const shake = new OscillatorNode(this.box, { frequency: 5.8 });
        const depth = new GainNode(this.box, { gain: 0 });
        depth.gain.setValueAtTime(0, at + 0.18);
        depth.gain.linearRampToValueAtTime(22, at + 0.34);
        shake.connect(depth).connect(voice.detune);
        shake.start(at); shake.stop(at + length + 0.15);
      }
      voice.connect(new GainNode(this.box, { gain: part })).connect(cut);
      voice.start(at); voice.stop(at + length + 0.15);
    }
  }

  /** 勝ちの曲の、16 分音符 1 つ分。8 小節の A と、それを高くした B をくり返す */
  victory(beat: number, at: number, level: number, into: AudioNode = this.#out) {
    const bar = Math.floor(beat / 16);
    const i = beat % 16;
    const place = bar % 8;
    // 2 回りめは、2 つ上の調で、楽器も全部
    const lap = Math.floor(bar / 8);
    const full = lap > 0 || level > 2;
    const key = 3 + Math.min(4, Math.max(0, level - 2)) + (lap % 2) * 2;
    const [root, ...chord] = CHORDS[place]!;
    const last = place === 7;
    // 太鼓。曲の頭と、8 小節ごとにシンバル。終わりの小節は、だだだだ、と埋める
    if (i === 0 && place % 4 === 0) this.crash(place ? 0.5 : 0.95, at, into);
    if (i % 4 === 0) this.kick(1, at, into);
    if (i === 4 || i === 12) { this.clap(0.95, at, into); this.#hiss(at, 0.13, this.#to(0.3, at, 0.13, { wet: 0.2, into }), 'bandpass', 2400, 1400, 0.7); }
    if (last && i > 9) this.#osc('triangle', 330 - (i - 9) * 30, 90, at, 0.13, this.#to(0.5, at, 0.13, { wet: 0.15, into }), 0.1);
    if (i % 4 === 2) this.hat(1.7, at, into); else if (full) this.hat(0.7, at, into);
    // 低音は、8 分で、下と上を行き来する
    if (i % 2 === 0) { const note = root! + key - 24 + (i % 4 ? 12 : 0); const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 1500, Q: 3 }); cut.connect(this.#to(0.42, at, TUNE * 1.9, { wet: 0, into })); this.#osc('sawtooth', hertz(note), hertz(note), at, TUNE * 1.9, cut); }
    // 和音は、シンコペーションで刻む
    if ([0, 3, 6, 10, 12].includes(i)) this.stab(chord.map((note) => note + key - 12), TUNE * (i === 6 ? 3.6 : 2.3), 0.062, at, into);
    // 細かい和音のくずし
    if (full) { const note = chord[[0, 1, 2, 1][i % 4]!]! + key + (i % 8 > 3 ? 12 : 0); this.bell(note, 0.2, 0.05, at, i % 2 ? 0.65 : -0.65, into); }
    for (const [from, long, note] of TUNES[place]!) if (from === i) {
      this.#sing(note + key, at, long * TUNE, 0.25, into);
      // 高い手なら、上にもう 1 つの声と、鐘
      if (level > 3) this.#sing((chord.map((one) => one + 12).find((one) => one > note) ?? chord[0]! + 24) + key, at, long * TUNE, 0.1, into);
      if (full) this.bell(note + key + 12, 0.45, 0.06, at, 0, into);
    }
  }

  /** 流局の曲の、16 分音符 1 つ分。やわらかい鍵盤と、低い音だけ */
  calm(beat: number, at: number, into: AudioNode = this.#out) {
    const bar = Math.floor(beat / 16) % 4;
    const i = beat % 16;
    const [root, ...chord] = ([[5, 9, 12, 16], [4, 7, 11, 14], [2, 5, 9, 12], [0, 4, 7, 11]] as const)[bar]!;
    const soft = (note: number, length: number, gain: number, pan = 0) => { this.#osc('sine', hertz(note), hertz(note), at, length, this.#to(gain, at, length, { wet: 0.5, pan, attack: 0.012, into })); this.#osc('triangle', hertz(note + 12), hertz(note + 12), at, length * 0.5, this.#to(gain * 0.16, at, length * 0.5, { wet: 0.5, pan, into })); };
    if (i === 0 || i === 10) { for (const [n, note] of chord.entries()) soft(note + 3 - 12, i ? 1 : 1.7, 0.12, (n - 1) * 0.4); soft(root + 3 - 24, 1.5, 0.34); }
    const note = ([[16, 0, 14, 0, 12, 0, 0, 9], [14, 0, 11, 0, 7, 0, 0, 11], [12, 0, 9, 0, 5, 0, 0, 9], [11, 0, 0, 7, 0, 0, 4, 0]] as const)[bar]![i / 2];
    if (i % 2 === 0 && note) soft(note + 3, 0.9, 0.17, 0.15);
    if (i % 4 === 2) this.hat(0.35, at, into);
    if (i === 0) this.#osc('sine', 90, 42, at, 0.25, this.#to(0.4, at, 0.25, { wet: 0, into }), 0.08);
  }

  // ---- 立直のあいだ鳴り続ける曲 ----
  /** heat は 1 から 4。太鼓だけで始まって、低音、鐘、和音の順に重なる。0 にすると、すっと消える */
  groove(heat: number) {
    this.#heat = Math.min(4, heat);
    const { gain } = this.#music;
    gain.cancelScheduledValues(this.box.currentTime);
    gain.setTargetAtTime(heat ? 0.2 + heat * 0.11 : 0, this.box.currentTime, heat ? 0.08 : 0.12);
    if (heat && !this.#loop) {
      this.#next = this.now + 0.05;
      this.#beat = 0;
      // 少し先まで、まとめて予約しておく。画面が重くても、拍がずれない
      this.#loop = window.setInterval(() => this.#ahead(), 60);
    }
    if (!heat && this.#loop) { clearInterval(this.#loop); this.#loop = 0; }
  }
  #ahead() {
    // 止まっていたあいだの分は、まとめて鳴らさずに捨てる
    if (this.#next < this.box.currentTime) this.#next = this.now;
    while (this.#next < this.box.currentTime + 0.25) { this.measure(this.#beat++, this.#next, this.#heat); this.#next += STEP; }
  }
  /** 曲の、16 分音符 1 つ分 */
  measure(beat: number, at: number, heat: number) {
    const into = this.#music;
    const i = beat % 16;
    const root = [-24, -24, -28, -26][Math.floor(beat / 16) % 4]! + (heat > 1 ? 1 : 0);
    if (i % 4 === 0) this.kick(0.9, at, into);
    if (heat > 1 && i % 8 === 4) this.clap(0.7, at, into);
    if (i % 2 === 0 || heat > 3) this.hat(i % 4 === 2 ? 1.3 : 0.7, at, into);
    if (heat > 1 && i % 4) { const loud = this.#to(0.34, at, STEP * 1.1, { wet: 0, into }); const cut = new BiquadFilterNode(this.box, { type: 'lowpass', frequency: 500 + heat * 260, Q: 5 }); cut.connect(loud); this.#osc('sawtooth', hertz(root), hertz(root), at, STEP * 1.1, cut); }
    if (heat > 2) this.bell(root + 36 + [0, 7, 12, 15, 19, 15, 12, 7][beat % 8]!, 0.16, 0.06 + heat * 0.012, at, beat % 2 ? 0.5 : -0.5, into);
    if (heat > 3 && (i === 0 || i === 6 || i === 12)) this.stab([root + 24, root + 31, root + 36, root + (Math.floor(beat / 16) % 4 < 2 ? 27 : 28)], STEP * 3, 0.05, at, into);
  }
}
