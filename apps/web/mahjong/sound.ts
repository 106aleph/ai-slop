// 効果音と曲。録音は 1 つも使わず、波を重ねて、その場で作る。
// どの音も「いつ鳴らすか」を受け取るので、拍に合わせて並べられる。

/** 440 Hz から半音でいくつ離れているか */
const hertz = (note: number) => 440 * 2 ** (note / 12);
const STEP = 60 / 156 / 4; // 156 拍の、16 分音符 1 つ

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
  boom(at = this.now, pan = 0) {
    this.#osc('sine', 110, 30, at, 0.6, this.#to(0.6, at, 0.6, { wet: 0.5, pan }), 0.25);
    this.#hiss(at, 0.5, this.#to(0.3, at, 0.5, { wet: 0.8, pan }), 'lowpass', 3000, 240);
    for (let i = 0; i < 9; i++) { const t = at + 0.12 + Math.random() * 0.5; this.#hiss(t, 0.02, this.#to(0.13, t, 0.02, { wet: 0.4, pan: pan + (Math.random() - 0.5) * 0.6 }), 'highpass', 4500); }
  }

  /** あがりのファンファーレ。level が上がるほど、高い調で、長い。鳴り終わるまでの秒数を返す */
  fanfare(level = 1, at = this.now, laps = level > 2 ? 2 : 1): number {
    const key = Math.min(5, level);
    const bars: [chord: number[], tune: (number | null)[]][] = [
      [[-12, -5, 0, 4], [12, null, 12, 12, null, 12, 16, null]],
      [[-7, 0, 5, 9], [17, null, 16, 14, null, 12, 14, null]],
      [[-5, 2, 7, 11], [19, null, 19, 19, null, 21, 23, null]],
      [[-12, 0, 4, 7], [24, null, null, 19, 24, null, 28, null]],
    ];
    let t = at;
    for (let lap = 0; lap < laps; lap++) for (const [chord, tune] of bars) {
      const up = key + lap * 2;
      this.stab(chord.map((note) => note + up), STEP * 7.5, 0.1, t);
      this.#osc('sawtooth', hertz(chord[0]! + up - 12), hertz(chord[0]! + up - 12), t, STEP * 7.5, this.#to(0.28, t, STEP * 7.5, { wet: 0 }));
      for (let i = 0; i < 8; i++) {
        const note = tune[i];
        if (note !== null && note !== undefined) { this.stab([note + up], STEP * 1.9, 0.14, t + i * STEP); this.bell(note + up + 12, 0.3, 0.07, t + i * STEP, i % 2 ? 0.4 : -0.4); }
        this.bell(chord[(i * 3) % 4]! + 24 + up, 0.12, 0.04, t + i * STEP, i % 2 ? -0.7 : 0.7);
        if (i % 4 === 0) this.kick(0.75, t + i * STEP);
        if (i % 4 === 2) this.hat(1, t + i * STEP);
        if (i === 4) this.clap(0.7, t + i * STEP);
      }
      t += STEP * 8;
    }
    const last = key + (laps - 1) * 2;
    this.impact(0.9, t);
    this.stab([-12, 0, 4, 7, 12, 16, 24].map((note) => note + last), 2.4, 0.1, t);
    for (let i = 0; i < 12; i++) this.bell([12, 16, 19, 24][i % 4]! + last + 12 * Math.floor(i / 4), 0.5, 0.07, t + i * 0.055, i % 2 ? 0.6 : -0.6);
    return t + 2.4 - at;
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
