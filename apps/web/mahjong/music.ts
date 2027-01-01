// 麻雀の曲。立直、あがり、流局の 3 つ。録音は使わず、波を重ねて、その場で作る。
// 3 つともイ短調で、あがりと流局は同じ和音と同じ節を使う。高さは、ラ（440 Hz）から半音でいくつ離れているか。

const hertz = (note: number) => 440 * 2 ** (note / 12);
type Note = readonly [from: number, long: number, note: number];
/** 1 小節の和音。[16 分でいくつめから, 低音, 上に重ねる音] */
type Chord = readonly [from: number, root: number, notes: readonly number[]];

// 前半の 8 小節。ファ、ミ、ラと下りて、ソとドで折り返す、都会の夜の和音
const F9: Chord = [0, -28, [-12, -9, -5, -2]];
const E7: Chord = [0, -29, [-13, -9, -7, -2]];
const A9: Chord = [0, -24, [-14, -10, -9, -5]];
const NIGHT: readonly (readonly Chord[])[] = [
  [F9], [E7], [A9], [[0, -26, [-16, -12, -11, -7]], [8, -33, [-17, -12, -11, -7]]],
  [F9], [E7], [A9], [[0, -31, [-15, -12, -9, -5]]],
];
// 後半の 8 小節。4 度ずつ進んで、ミで張りつめて、ラへ帰る
const RISE: readonly (readonly Chord[])[] = [
  [[0, -31, [-16, -12, -9, -5]]], [[0, -26, [-16, -12, -10, -5]]], [[0, -33, [-17, -14, -10, -7]]], [[0, -28, [-17, -14, -12, -9]]],
  [[0, -34, [-19, -16, -12, -10]]], [[0, -29, [-19, -13, -9, -2]]], [A9], [A9],
];
const HOOK: readonly (readonly Note[])[] = [
  [[2, 1, 0], [3, 3, 3], [6, 2, 5], [8, 3, 7], [11, 3, 10], [14, 2, 7]],
  [[0, 3, 5], [3, 3, 3], [6, 4, -1], [12, 2, 2], [14, 2, -1]],
  [[0, 6, 0], [8, 2, 3], [10, 1, 5], [11, 4, 7]],
  [[0, 3, 8], [3, 3, 5], [6, 2, 1], [8, 3, 7], [11, 3, 3], [14, 2, 5]],
  [[2, 1, 0], [3, 3, 3], [6, 2, 5], [8, 3, 7], [11, 3, 10], [14, 2, 12]],
  [[0, 3, 11], [3, 3, 10], [6, 5, 7], [12, 2, 5], [14, 2, 2]],
  [[0, 8, 3], [10, 2, 2], [12, 2, 0], [14, 2, -2]],
  [[0, 5, 0], [6, 5, 9], [12, 4, 7]],
];
const SOAR: readonly (readonly Note[])[] = [
  [[0, 6, 12], [6, 2, 10], [8, 4, 8], [12, 4, 7]],
  [[0, 3, 5], [3, 3, 7], [6, 6, 8], [12, 2, 7], [14, 2, 5]],
  [[0, 6, 7], [6, 2, 5], [8, 4, 3], [12, 4, 2]],
  [[0, 3, 0], [3, 3, 2], [6, 7, 3], [14, 2, 5]],
  [[0, 6, 8], [6, 2, 7], [8, 4, 5], [12, 4, 2]],
  [[0, 3, -1], [3, 3, 2], [6, 4, 5], [10, 6, 11]],
  [[0, 8, 12], [8, 2, 10], [10, 2, 7], [12, 4, 5]],
  [[0, 2, 7], [3, 2, 7], [6, 4, 10], [12, 1, 5], [13, 1, 6], [14, 2, 7]],
];
/** 低音の跳ね方。[16 分でいくつめ, 長さ, 根っこからの高さ, 強さ] */
const BASS = [[0, 2.4, 0, 1], [3, 1, 0, 0.7], [6, 0.8, 12, 0.85], [7, 1, 0, 0.6], [10, 1.6, 7, 0.8], [12, 0.7, 12, 0.9], [14, 1.4, 0, 0.8]] as const;
/** 立直の節。箏の音階（ラ、シ♭、レ、ミ、ファ）で、2 小節 */
const KOTO: readonly (readonly [from: number, note: number])[] = [[0, 12], [3, 8], [6, 7], [8, 5], [11, 7], [14, 1], [16, 0], [19, 1], [22, 5], [24, 7], [26, 8], [27, 7], [30, 13]];

/** 立直、あがり、流局 */
type Kind = 'reach' | 'win' | 'draw';
/** 16 分音符 1 つの長さ */
const STEPS: Record<Kind, number> = { reach: 60 / 172 / 4, win: 60 / 126 / 4, draw: 60 / 76 / 4 };
/** 曲 1 つ分の出口。前の曲の余韻ごと捨てられるように、曲が変わるたびに作る */
interface Stage { readonly kind: Kind; readonly out: GainNode; readonly tone: GainNode; readonly echo: GainNode; last: number }

export class Music {
  readonly #box: BaseAudioContext;
  readonly #out: AudioNode;
  readonly #room: AudioNode;
  readonly #noise: AudioBuffer;
  readonly #warm: Float32Array<ArrayBuffer>;
  #stage: Stage | null = null;
  #timer = 0;
  #level = 0;
  /** 鳴らし終わったら外す部品と、その時刻。つないだままだと、黙っていても計算され続けて、だんだん重くなる */
  #used: [until: number, node: AudioNode][] = [];

  constructor(box: BaseAudioContext, out: AudioNode, room: AudioNode, noise: AudioBuffer) {
    [this.#box, this.#out, this.#room, this.#noise] = [box, out, room, noise];
    this.#warm = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i - 256) / 256 * 2.6));
  }

  /** 曲を流す。もう流れている曲なら、止めずに、激しさだけを次の区切りから変える */
  play(kind: Kind, level: number) {
    this.#level = level;
    const now = this.#box.currentTime;
    const loud = kind === 'win' ? 0.5 + level * 0.02 : kind === 'draw' ? 0.5 : 0.28 + level * 0.04;
    if (this.#stage?.kind === kind) { this.#stage.out.gain.setTargetAtTime(loud, now, 0.2); return; }
    this.stop();
    const stage = this.#stage = this.#setup(kind);
    stage.out.gain.setTargetAtTime(loud, now, 0.004);
    const step = STEPS[kind];
    let [beat, next, heat] = [0, now + 0.04, level];
    // 少し先まで、まとめて予約しておく。画面が重くても、拍がずれない
    const ahead = () => {
      while (this.#used[0] && this.#used[0][0] < this.#box.currentTime) this.#used.shift()![1].disconnect();
      // 止まっていたあいだの分は、まとめて鳴らさずに捨てる
      if (next < this.#box.currentTime) next = this.#box.currentTime + 0.01;
      for (; next < this.#box.currentTime + 0.3; beat++, next += step) {
        if (beat % 8 === 0) heat = this.#level;
        if (kind === 'win') this.#win(stage, beat, next, heat, step); else if (kind === 'draw') this.#draw(stage, beat, next, step); else this.#reach(stage, beat, next, heat, step);
      }
    };
    ahead();
    this.#timer = window.setInterval(ahead, 60);
  }
  /** すっと消して、余韻ごと捨てる。kinds を渡すと、その曲のときだけ止める */
  stop(...kinds: Kind[]) {
    const [old, used] = [this.#stage, this.#used];
    if (!old || (kinds.length && !kinds.includes(old.kind))) return;
    clearInterval(this.#timer);
    this.#stage = null;
    this.#used = [];
    const now = this.#box.currentTime;
    old.out.gain.cancelScheduledValues(now);
    old.out.gain.setTargetAtTime(0, now, 0.14);
    window.setTimeout(() => { old.out.disconnect(); for (const [, node] of used) node.disconnect(); }, 1500);
  }

  /** やまびこは、付点 8 分で左右に跳ねる */
  #setup(kind: Kind): Stage {
    const [box, step] = [this.#box, STEPS[kind]];
    const out = new GainNode(box, { gain: 0 });
    out.connect(this.#out);
    // 和音と旋律は、キックのたびに少し引っこむ。太鼓と取り合わず、曲が弾む
    const tone = new GainNode(box);
    tone.connect(out);
    const echo = new GainNode(box, { gain: 0.34 });
    const [left, right] = [new DelayNode(box, { delayTime: step * 3, maxDelayTime: 2 }), new DelayNode(box, { delayTime: step * 3, maxDelayTime: 2 })];
    const dark = new BiquadFilterNode(box, { type: 'lowpass', frequency: 2600 });
    echo.connect(dark).connect(left).connect(right).connect(new GainNode(box, { gain: 0.36 })).connect(dark);
    left.connect(new StereoPannerNode(box, { pan: -0.75 })).connect(tone);
    right.connect(new StereoPannerNode(box, { pan: 0.75 })).connect(tone);
    return { kind, out, tone, echo, last: 0 };
  }

  // ---- 部品 ----
  /** どの音も 4 秒で鳴り終わる */
  #keep<T extends AudioNode>(node: T): T { this.#used.push([this.#box.currentTime + 4, node]); return node; }
  #env(into: AudioNode, at: number, gain: number, length: number, attack = 0.003, hold = 0): GainNode {
    const loud = this.#keep(new GainNode(this.#box, { gain: 0 }));
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(gain, at + attack);
    if (hold) loud.gain.setValueAtTime(gain, at + Math.max(attack, hold));
    loud.gain.exponentialRampToValueAtTime(0.0005, at + Math.max(attack, hold) + length);
    loud.connect(into);
    return loud;
  }
  #wet(from: AudioNode, gain: number, into = this.#room) { from.connect(this.#keep(new GainNode(this.#box, { gain }))).connect(into); }
  #part(into: AudioNode, gain: number) { const part = new GainNode(this.#box, { gain }); part.connect(into); return part; }
  #pan(into: AudioNode, pan: number) { const place = this.#keep(new StereoPannerNode(this.#box, { pan })); place.connect(into); return place; }
  #osc(type: OscillatorType, note: number, at: number, length: number, into: AudioNode, detune = 0) {
    const voice = new OscillatorNode(this.#box, { type, frequency: hertz(note), detune });
    voice.connect(into);
    voice.start(at);
    voice.stop(at + length);
    return voice;
  }
  #hiss(type: BiquadFilterType, frequency: number, Q: number, at: number, length: number, into: AudioNode) {
    const source = new AudioBufferSourceNode(this.#box, { buffer: this.#noise, loop: true });
    source.connect(new BiquadFilterNode(this.#box, { type, frequency, Q })).connect(into);
    source.start(at, Math.random());
    source.stop(at + length);
  }

  // ---- 太鼓 ----
  #kick(s: Stage, at: number, power = 1, duck = 0.45, back = 0.2) {
    const body = new OscillatorNode(this.#box, { frequency: 48 });
    body.frequency.setValueAtTime(210, at);
    body.frequency.exponentialRampToValueAtTime(74, at + 0.03);
    body.frequency.exponentialRampToValueAtTime(46, at + 0.14);
    const warm = new WaveShaperNode(this.#box, { curve: this.#warm });
    body.connect(new GainNode(this.#box, { gain: 0.8 })).connect(warm).connect(this.#env(s.out, at, 0.44 * power, 0.18, 0.002, 0.03));
    body.start(at); body.stop(at + 0.32);
    this.#hiss('bandpass', 3600, 0.7, at, 0.02, this.#env(s.out, at, 0.3 * power, 0.014, 0.001));
    s.tone.gain.setValueAtTime(duck, at);
    s.tone.gain.linearRampToValueAtTime(1, at + back);
  }
  #snare(s: Stage, at: number, power = 1, wet = 0.14) {
    const body = this.#env(s.out, at, 0.42 * power, 0.11, 0.001);
    const voice = this.#osc('triangle', -14, at, 0.14, body);
    voice.frequency.setValueAtTime(330, at);
    voice.frequency.exponentialRampToValueAtTime(185, at + 0.03);
    const wires = this.#env(s.out, at, 0.5 * power, 0.15, 0.001);
    this.#hiss('bandpass', 2100, 0.6, at, 0.2, wires);
    this.#hiss('highpass', 5200, 0.7, at, 0.2, wires);
    if (power > 0.5) this.#wet(wires, wet);
  }
  #hat(s: Stage, at: number, power = 1, open = false) { this.#hiss('highpass', open ? 7200 : 8600, 1, at, open ? 0.2 : 0.06, this.#env(this.#pan(s.out, 0.22), at, 0.34 * power, open ? 0.16 : 0.035, 0.001)); }
  #crash(s: Stage, at: number, power = 1) {
    for (const pan of [-0.6, 0.6]) { const loud = this.#env(this.#pan(s.out, pan), at, 0.2 * power, 1.7, 0.002); this.#hiss('highpass', 4800 + pan * 1500, 0.7, at, 1.75, loud); this.#wet(loud, 0.3); }
  }
  /** 小節の終わりへ向けて、雑音がせり上がる */
  #sweep(s: Stage, at: number, length: number, power = 1) {
    const loud = this.#keep(new GainNode(this.#box, { gain: 0 }));
    loud.gain.setValueAtTime(0.001, at);
    loud.gain.exponentialRampToValueAtTime(0.2 * power, at + length);
    loud.gain.linearRampToValueAtTime(0, at + length + 0.02);
    const cut = new BiquadFilterNode(this.#box, { type: 'bandpass', frequency: 500, Q: 1.4 });
    cut.frequency.setValueAtTime(500, at);
    cut.frequency.exponentialRampToValueAtTime(7000, at + length);
    const source = new AudioBufferSourceNode(this.#box, { buffer: this.#noise, loop: true });
    source.connect(cut).connect(loud).connect(s.out);
    source.start(at); source.stop(at + length + 0.03);
  }

  // ---- 楽器 ----
  /** 弾くたびに口が開いて閉じる低音。スマホの小さなスピーカーでも線が聞こえるように、倍音を足す */
  #bass(s: Stage, note: number, at: number, length: number, power = 1) {
    const loud = this.#env(s.tone, at, 0.15 * power, 0.05, 0.004, length);
    const cut = new BiquadFilterNode(this.#box, { type: 'lowpass', frequency: 300, Q: 5 });
    cut.frequency.setValueAtTime(500 + 1500 * power, at);
    cut.frequency.exponentialRampToValueAtTime(320, at + Math.min(0.2, length + 0.04));
    cut.connect(new WaveShaperNode(this.#box, { curve: this.#warm })).connect(loud);
    const end = length + 0.08;
    const part = this.#part(cut, 0.42);
    this.#osc('sawtooth', note, at, end, part);
    this.#osc('square', note, at, end, part, 6);
    this.#osc('sine', note, at, end, this.#part(loud, 0.5));
  }
  /** 電気ピアノ。頭だけ鐘のように硬く、あとは丸い */
  #keys(s: Stage, notes: readonly number[], at: number, length: number, gain: number) {
    for (const [i, note] of notes.entries()) {
      const late = at + i * 0.006;
      const f = hertz(note);
      const loud = this.#env(this.#pan(s.tone, (i - 1.5) * 0.35), late, gain, length, 0.003);
      const voice = this.#osc('sine', note, late, length + 0.01, loud);
      for (const [times, deep, fade] of [[1, 1.5, 0.5], [7, 0.55, 0.07]] as const) {
        const depth = new GainNode(this.#box, { gain: 0 });
        depth.gain.setValueAtTime(f * deep, late);
        depth.gain.exponentialRampToValueAtTime(f * 0.02, late + Math.min(length, fade));
        const push = new OscillatorNode(this.#box, { frequency: f * times });
        push.connect(depth).connect(voice.frequency);
        push.start(late); push.stop(late + length + 0.01);
      }
      this.#wet(loud, 0.16);
    }
  }
  /** 左右に広がる、厚い和音。open で明るさが変わる */
  #wide(s: Stage, notes: readonly number[], at: number, length: number, gain: number, open: number, attack = 0.006) {
    const cut = new BiquadFilterNode(this.#box, { type: 'lowpass', frequency: open, Q: 0.9 });
    cut.frequency.setValueAtTime(open, at);
    cut.frequency.exponentialRampToValueAtTime(Math.max(300, open * 0.35), at + length);
    const loud = this.#env(s.tone, at, gain, 0.12, attack, length);
    cut.connect(loud);
    this.#wet(loud, 0.22);
    for (const pan of [-0.8, 0.8]) { const side = this.#pan(cut, pan); for (const note of notes) for (const cents of [-4, 9]) this.#osc('sawtooth', note, at, length + 0.14, side, cents * Math.sign(pan)); }
  }
  /** 旋律。前の音からなめらかにつながって、伸ばすと遅れて震える */
  #lead(s: Stage, note: number, at: number, length: number, gain: number, pan = 0, slide = true) {
    const loud = this.#env(this.#pan(s.tone, pan), at, gain, 0.07, 0.006, length * 0.9);
    this.#wet(loud, 0.15);
    this.#wet(loud, 1, s.echo);
    const cut = new BiquadFilterNode(this.#box, { type: 'lowpass', frequency: 2400, Q: 2.2 });
    cut.frequency.setValueAtTime(5600, at);
    cut.frequency.exponentialRampToValueAtTime(2300, at + 0.22);
    cut.connect(loud);
    const end = length + 0.1;
    const near = slide && s.last && Math.abs(s.last - note) < 8 ? s.last : note;
    for (const [type, cents, part] of [['sawtooth', -6, 0.42], ['sawtooth', 7, 0.42], ['square', 0, 0.26]] as const) {
      const voice = this.#osc(type, note, at, end, this.#part(cut, part), cents);
      voice.frequency.setValueAtTime(hertz(near), at);
      voice.frequency.exponentialRampToValueAtTime(hertz(note), at + 0.035);
      if (length > 0.35) {
        const shake = new OscillatorNode(this.#box, { frequency: 5.4 });
        const depth = new GainNode(this.#box, { gain: 0 });
        depth.gain.setValueAtTime(0, at + 0.2);
        depth.gain.linearRampToValueAtTime(18, at + 0.42);
        shake.connect(depth).connect(voice.detune);
        shake.start(at); shake.stop(at + end);
      }
    }
    if (slide) s.last = note;
  }
  /** 箏のように弾く音。弾いた瞬間だけ、少し高い */
  #pluck(s: Stage, note: number, at: number, gain: number, pan = 0, length = 0.5) {
    const loud = this.#env(this.#pan(s.tone, pan), at, gain, length, 0.002);
    this.#wet(loud, 0.2);
    this.#wet(loud, 0.8, s.echo);
    const cut = new BiquadFilterNode(this.#box, { type: 'lowpass', frequency: 900, Q: 1.5 });
    cut.frequency.setValueAtTime(Math.min(9000, hertz(note) * 9), at);
    cut.frequency.exponentialRampToValueAtTime(Math.max(500, hertz(note) * 1.4), at + length * 0.5);
    cut.connect(loud);
    for (const [type, up] of [['sawtooth', 0], ['triangle', 12]] as const) {
      const voice = this.#osc(type, note + up, at, length + 0.01, cut);
      voice.detune.setValueAtTime(45, at);
      voice.detune.linearRampToValueAtTime(0, at + 0.045);
    }
  }

  // ---- あがりの曲 ----
  /**
   * 1 拍 126。前半 8 小節、後半 8 小節、太鼓が抜ける 4 小節で 1 回り。
   * level（0 から 6）が上がるほど、刻み、厚い和音、上の声が増えて、最後は太鼓が細かく割れる。
   */
  #win(s: Stage, beat: number, straight: number, level: number, step: number) {
    const bar = Math.floor(beat / 16) % 20;
    const i = beat % 16;
    const at = straight + (i % 2 ? step * 0.14 : 0); // 裏を少し遅らせて、跳ねさせる
    const [rise, rest] = [bar > 7 && bar < 16, bar > 15];
    const place = bar % 8;
    const chords = (rise ? RISE : NIGHT)[place]!;
    const [, root, notes] = chords.findLast(([from]) => from <= i)!;
    const fill = (place === 7 || bar === 19) && i > 11;

    if (!rest) {
      if (i % 4 === 0 && !(fill && !rise)) this.#kick(s, at);
      if (level > 4 && (i === 7 || i === 10)) this.#kick(s, at, 0.6, 0.7, 0.1);
      if (i === 4 || i === 12) this.#snare(s, at);
      if (i % 4 === 2) this.#hat(s, at, 1.1, true); else this.#hat(s, at, [0.55, 0.3, 0, 0.45][i % 4]);
      if (level > 2 && [7, 9, 15].includes(i)) this.#snare(s, at, 0.22);
    } else if (i % 4 === 2) this.#hat(s, at, 0.5);
    if (fill) this.#snare(s, at, 0.45 + (i - 11) * 0.13);
    if (i === 0 && (bar === 0 || bar === 8)) this.#crash(s, at);
    if (i === 0 && (bar === 7 || bar === 19)) this.#sweep(s, at, step * 16);

    // 抜けるところでは、低音は小節の頭だけ。戻ってきたときに効く
    for (const [from, long, up, power] of BASS) if (from === i && (!rest || from === 0 || bar === 19)) this.#bass(s, root + (up === 7 && rise && place === 4 ? 6 : up), at, step * (rest && from === 0 ? 7 : long), power);
    // 次の小節の根っこへ、半音ずらして入る
    if (i === 15 && !rest && place % 2) this.#bass(s, (rise ? RISE : NIGHT)[(place + 1) % 8]![0]![1] + 1, at, step * 0.8, 0.6);

    if (rest ? i === 0 || i === 8 && chords.length > 1 : [0, 3, 6, 10].includes(i)) this.#keys(s, notes, at, rest ? 1.6 : i === 0 ? 0.6 : 0.34, rest ? 0.15 : i === 0 ? 0.14 : 0.12);
    if (level > 2 && !rest && (i === 3 || i === 10)) this.#wide(s, notes.map((note) => note + 12), at, step * (i === 3 ? 2.2 : 3.5), 0.075, 4200 + level * 500);
    if (level > 0 && (rise || rest)) { const walk = notes[[0, 2, 1, 3][i % 4]!]! + 12 + (i % 8 > 3 ? 12 : 0); this.#pluck(s, walk, at, rest ? 0.05 + beat % 64 * 0.0006 : 0.05, i % 2 ? 0.6 : -0.6, 0.22); }

    if (rest) return;
    for (const [from, long, note] of (rise ? SOAR : HOOK)[place]!) if (from === i) {
      this.#lead(s, note, at, long * step, 0.3);
      // 高い手なら、和音の中の近い音で、下から支える
      const under = notes.map((one) => one + 12).filter((one) => one < note - 2).at(-1);
      if (level > 1 && rise && under !== undefined) this.#lead(s, under, at, long * step, 0.085, 0.45, false);
      if (level > 3) this.#pluck(s, note + 12, at, 0.055, -0.4, 0.3);
    }
  }

  // ---- 流局の曲 ----
  /** 1 拍 76。あがりの曲と同じ和音と節を、電気ピアノで、うんとゆっくり弾く。針の音がうっすら鳴る */
  #draw(s: Stage, beat: number, straight: number, step: number) {
    const bar = Math.floor(beat / 16);
    const i = beat % 16;
    const at = straight + (i % 2 ? step * 0.3 : 0);
    const [, root, notes] = NIGHT[bar % 8]!.findLast(([from]) => from <= i)!;
    if (i === 0 || i === 8 && NIGHT[bar % 8]!.length > 1) this.#keys(s, notes, at, 2.4, 0.16); else if (i === 10) this.#keys(s, notes, at, 0.9, 0.1);
    if (i === 0 || i === 7 || i === 10) this.#kick(s, at, i ? 0.42 : 0.6, 0.72, 0.3);
    if (i === 4 || i === 12) this.#snare(s, at + 0.012, 0.36);
    if (i % 2 === 0) this.#hat(s, at, i % 4 ? 0.5 : 0.28);
    if (i === 0 || i === 8 || i === 11) this.#bass(s, root, at, step * (i === 11 ? 2 : 5), 0.42);
    for (const [from, long, note] of bar % 16 < 8 ? HOOK[bar % 8]! : []) if (from === i) this.#keys(s, [note], at, 0.5 + long * step, 0.24);
    for (let n = 0; n < 2; n++) if (Math.random() < 0.3) { const late = at + Math.random() * step; this.#hiss('bandpass', 2500 + Math.random() * 3500, 3, late, 0.01, this.#env(this.#pan(s.out, Math.random() * 1.4 - 0.7), late, 0.06, 0.006, 0.001)); }
  }

  // ---- 立直の曲 ----
  /**
   * 1 拍 172。太鼓は倍の速さで割れて、低音は長くうなる。
   * heat（1 から 4）が上がると、心臓の音と針の刻みだけだったところに、太鼓と低音、箏、和音の刻みが入る。
   */
  #reach(s: Stage, beat: number, at: number, heat: number, step: number) {
    const bar = Math.floor(beat / 16) % 8;
    const i = beat % 16;
    const root = [-24, -24, -23, -24, -24, -24, -28, -29][bar]!;
    const last = bar === 7;
    if (heat < 2) {
      if (i === 0 || i === 3) this.#kick(s, at, i ? 0.55 : 0.85, 0.7);
      if (i % 4 === 0) this.#hat(s, at, i % 8 ? 0.5 : 0.8);
      if (i === 0 && bar % 2 === 0) this.#growl(s, root, at, step * 30, 340);
      return;
    }
    if (i === 0 || i === 10 || (last && i === 6)) this.#kick(s, at, 1, 0.55, 0.13);
    if (i === 4 || i === 12) this.#snare(s, at, 1);
    if ([7, 9, 15].includes(i)) this.#snare(s, at, 0.2);
    if (last && i > 12) this.#snare(s, at, 0.4 + (i - 12) * 0.12);
    this.#hat(s, at, i % 4 === 2 ? 0.95 : i % 2 ? 0.3 : 0.6, heat > 3 && i === 6);
    if (i === 0 && bar === 0) this.#crash(s, at, 0.8);
    if (i === 0) this.#growl(s, root, at, step * 9, 500 + heat * 260);
    if (i === 10) this.#growl(s, root + (bar % 2 ? 12 : 0), at, step * 2.4, 900 + heat * 260);
    if (i === 13) this.#growl(s, root + 1, at, step * 2.2, 700 + heat * 260);
    if (heat > 2) for (const [from, note] of KOTO) if (from === beat % 32) this.#pluck(s, note, at, 0.24, from % 4 ? 0.4 : -0.3, 0.55);
    if (heat > 3 && (i === 3 || i === 6 || i === 14)) this.#wide(s, bar === 2 ? [1, 5, 8] : bar > 5 ? [-4, 0, 7] : [0, 3, 7], at, step * 1.4, 0.1, 5200);
  }
  /** うなる低音。ずれた 2 本の波がぶつかって、ゆっくり口を動かす */
  #growl(s: Stage, note: number, at: number, length: number, open: number) {
    const loud = this.#env(s.tone, at, 0.15, 0.06, 0.008, length);
    const cut = new BiquadFilterNode(this.#box, { type: 'lowpass', frequency: open, Q: 3.5 });
    cut.frequency.setValueAtTime(open * 0.45, at);
    cut.frequency.linearRampToValueAtTime(open, at + length * 0.45);
    cut.frequency.linearRampToValueAtTime(open * 0.4, at + length);
    cut.connect(new WaveShaperNode(this.#box, { curve: this.#warm })).connect(loud);
    for (const cents of [-16, 15]) this.#osc('sawtooth', note, at, length + 0.08, this.#part(cut, 0.4), cents);
    this.#osc('sine', note - 12, at, length + 0.08, this.#part(loud, 0.8));
  }
}
