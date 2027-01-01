// 麻雀の曲。立直、あがり、流局の 3 つ。本物の楽器を 1 音ずつ録った docs/band/band.mp3 を、その場で並べて演奏する。
// あがりの曲は 6 つあって、手の高さで選ぶ。ここには「夜」だけを書き、残りは tunes.ts にある。流局は「夜」と同じ和音と同じ節を使う。高さは、ラ（440 Hz）から半音でいくつ離れているか。
import { MARK, slots, type Name } from './band.ts';
import { chordOf, melodyOf, shelfOf, tuneFor, type Tune } from './tunes.ts';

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
const STEPS: Record<Kind, number> = { reach: 60 / 160 / 4, win: 60 / 126 / 4, draw: 60 / 76 / 4 };
/** 曲 1 つ分の出口。前の曲の余韻ごと捨てられるように、曲が変わるたびに作る。*/
interface Stage { readonly kind: Kind; readonly out: GainNode; readonly room: GainNode }
interface Play { gain?: number; pan?: number; wet?: number; /** 鳴らす長さ。なければ最後まで */ long?: number; /** 何半音ずれたところから入るか */ bend?: number; /** 人の手の、時刻のばらつき（秒） */ loose?: number }
/** 音の高さから、いちばん近い録音の場所を引く */
const PLACES = Map.groupBy(slots(), ({ name }) => name);

export class Music {
  readonly #box: BaseAudioContext;
  readonly #out: AudioNode;
  /** 録音。読み終わるまでは null で、曲は始まらずに待つ。読めなければ、曲なしで遊べる */
  #tape: AudioBuffer | null = null;
  /** mp3 を開いたときの、頭のずれ（秒） */
  #shift = 0;
  readonly #hall: AudioBuffer;
  #stage: Stage | null = null;
  #timer = 0;
  /** 流れているあがりの曲。null なら「夜」 */
  #tune: Tune | null = null;
  #level = 0;
  /** 棚ごとの、あがりの曲を流した回数。始まりは、開くたびに違う */
  readonly #turns = Array.from({ length: 3 }, () => Math.floor(Math.random() * 2));
  /** 鳴らし終わったら外す部品と、その時刻。つないだままだと、黙っていても計算され続けて、だんだん重くなる */
  #used: [until: number, node: AudioNode][] = [];

  constructor(box: BaseAudioContext, out: AudioNode) {
    [this.#box, this.#out] = [box, out];
    // 小さなホールの響き。遠くへ行くほど、高い音から先に消える
    this.#hall = box.createBuffer(2, Math.ceil(box.sampleRate * 1.3), box.sampleRate);
    for (const side of [0, 1]) {
      const wave = this.#hall.getChannelData(side);
      let soft = 0;
      for (let i = 0; i < wave.length; i++) { const far = i / wave.length; soft += (Math.random() * 2 - 1 - soft) * (0.5 * (1 - far) ** 2 + 0.03); wave[i] = soft * (1 - far) ** 3; }
    }
    void this.#load().catch(() => { /* 曲がなくても遊べる */ });
  }
  async #load() {
    const response = await fetch('band/band.mp3');
    if (!response.ok) return;
    const tape = await this.#box.decodeAudioData(await response.arrayBuffer());
    const mark = tape.getChannelData(0).subarray(0, Math.round(tape.sampleRate * (MARK + 0.3))).findIndex((x) => Math.abs(x) > 0.3);
    if (mark < 0) return;
    this.#shift = mark / tape.sampleRate - MARK;
    this.#tape = tape;
  }

  /** 曲を流す。もう流れている曲なら、止めずに、激しさだけを次の区切りから変える */
  play(kind: Kind, level: number) {
    this.#level = level;
    const now = this.#box.currentTime;
    const on = this.#stage?.kind === kind;
    // 流れている途中では、曲を替えない
    const tune = on ? this.#tune : this.#tune = kind === 'win' ? tuneFor(level, this.#turns[shelfOf(level)]!++) : null;
    const loud = kind === 'win' ? (tune?.loud ?? 0.5) + level * 0.02 : kind === 'draw' ? 0.5 : 0.28 + level * 0.04;
    if (on) { this.#stage!.out.gain.setTargetAtTime(loud, now, 0.2); return; }
    this.stop();
    const stage = this.#stage = this.#setup(kind);
    stage.out.gain.setTargetAtTime(loud, now, 0.004);
    const step = tune ? 15 / tune.tempo : STEPS[kind];
    let [beat, next, heat] = [0, now + 0.04, level];
    // 少し先まで、まとめて予約しておく。画面が重くても、拍がずれない
    const ahead = () => {
      if (!this.#tape) return;
      while (this.#used[0] && this.#used[0][0] < this.#box.currentTime) this.#used.shift()![1].disconnect();
      // 止まっていたあいだの分は、まとめて鳴らさずに捨てる
      if (next < this.#box.currentTime) next = this.#box.currentTime + 0.01;
      for (; next < this.#box.currentTime + 0.3; beat++, next += step) {
        if (beat % 8 === 0) heat = this.#level;
        if (tune) this.#score(stage, tune, beat, next, heat, step); else if (kind === 'win') this.#win(stage, beat, next, heat, step); else if (kind === 'draw') this.#draw(stage, beat, next, step); else this.#reach(stage, beat, next, heat, step);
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

  #setup(kind: Kind): Stage {
    const out = new GainNode(this.#box, { gain: 0 });
    out.connect(this.#out);
    const room = new GainNode(this.#box, { gain: 0.9 });
    room.connect(new ConvolverNode(this.#box, { buffer: this.#hall })).connect(out);
    return { kind, out, room };
  }

  // ---- 演奏 ----
  /** どの音も 4 秒で鳴り終わる */
  #keep<T extends AudioNode>(node: T): T { this.#used.push([this.#box.currentTime + 4, node]); return node; }
  /** 1 音鳴らす。key は MIDI の番号。強さと時刻は、人が弾くくらいに、少しずつばらつく */
  #hit(s: Stage, name: Name, key: number, at: number, { gain = 0.5, pan = 0, wet = 0.15, long, bend = 0, loose = 0.005 }: Play = {}) {
    const place = PLACES.get(name)!.reduce((a, b) => Math.abs(b.key - key) < Math.abs(a.key - key) ? b : a);
    const speed = 2 ** ((key - place.key) / 12);
    const start = at + Math.random() * loose;
    const full = place.long / speed;
    const length = Math.min(full, long ?? full);
    const voice = new AudioBufferSourceNode(this.#box, { buffer: this.#tape, playbackRate: speed });
    if (bend) { voice.playbackRate.setValueAtTime(speed * 2 ** (bend / 12), start); voice.playbackRate.exponentialRampToValueAtTime(speed, start + 0.07); }
    const loud = this.#keep(new GainNode(this.#box, { gain: gain * (0.9 + Math.random() * 0.2) }));
    // 弦や息を止めるときのように、短く消す
    if (length < full) loud.gain.setTargetAtTime(0, start + length, 0.035);
    voice.connect(loud);
    const seat = this.#keep(new StereoPannerNode(this.#box, { pan }));
    loud.connect(seat).connect(s.out);
    if (wet) { const send = this.#keep(new GainNode(this.#box, { gain: wet })); seat.connect(send).connect(s.room); }
    voice.start(start, place.at + this.#shift, place.long);
    if (length < full) voice.stop(start + length + 0.2);
  }
  #chord(s: Stage, name: Name, notes: readonly number[], at: number, play: Play) { for (const [i, note] of notes.entries()) this.#hit(s, name, note + 69, at + i * 0.004, { ...play, pan: (play.pan ?? 0) + (i - (notes.length - 1) / 2) * 0.14 }); }
  #drum(s: Stage, key: number, at: number, gain: number, pan = 0) { this.#hit(s, 'kit', key, at, { gain, pan, wet: 0.1, loose: 0.003 }); }

  // ---- あがりの曲 ----
  /** tunes.ts の楽譜の、16 分音符 1 つ分 */
  #score(s: Stage, tune: Tune, beat: number, straight: number, level: number, step: number) {
    const i = beat % 16;
    const at = straight + tune.swing(i) * step;
    const all = tune.form.flatMap((section) => section.chords.map((_, place) => ({ section, place })));
    const bar = Math.floor(beat / 16) % all.length;
    const { section, place } = all[bar]!;
    const names = section.chords[place]!.split(' ');
    const chord = chordOf(names[Math.floor(i / 16 * names.length)]!);
    const after = all[(bar + 1) % all.length]!;
    const coming = chordOf(after.section.chords[after.place]!.split(' ')[0]!);
    const fill = place === section.chords.length - 1 && i > 9;
    if (i === 0 && place === 0 && section.where !== 'C') this.#hit(s, 'crash', 49, at, { gain: 0.36, pan: -0.3 });
    // 変わり目の埋め方。和太鼓の曲は、左右で打ち合う
    if (fill) { const n = i - 10; if (tune.fill === 'taiko') this.#hit(s, 'taiko', n % 2 ? 52 : 43, at, { gain: 0.45 + n * 0.06, pan: n % 2 ? 0.4 : -0.4, wet: 0.35 }); else if (tune.swing(2) ? n % 2 === 0 : true) this.#drum(s, [38, 38, 48, 48, 45, 41][n]!, at, 0.4 + n * 0.05, (2 - n) * 0.12); }

    for (const part of tune.parts) {
      const mark = part.hits[beat % part.hits.length]!;
      if (mark === '.' || !part.in.includes(section.where) || level < (part.from ?? 0)) continue;
      const play: Play = { gain: part.gain, pan: part.pan ?? 0, wet: part.wet ?? 0.12, ...(part.long ? { long: part.long * step } : {}) };
      if (part.name === 'bass' || part.name === 'upright') {
        const key = mark === 'a' ? coming.root - 1 : chord.root + ({ t: chord.third, 5: chord.fifth, 8: 12 }[mark] ?? 0);
        this.#hit(s, part.name, key, at, play);
        continue;
      }
      play.gain = part.gain * Number(mark) / 9;
      if (part.key !== undefined) { if (!fill || part.key !== 38) this.#hit(s, part.name, part.key, at, { ...play, loose: 0.003 }); } else this.#chord(s, part.name, chord.notes.map((note) => note - 69 + (part.up ?? 0)), at, play);
    }
    for (const [from, long, note] of melodyOf(section.tune[place]!).notes) if (from === i) for (const lead of section.leads) {
      if (level < (lead.from ?? 0)) continue;
      const key = lead.under ? chord.notes.map((near) => near + 12).filter((near) => near < note - 2).at(-1) : note + (lead.up ?? 0);
      const blown = ['sax', 'trumpet', 'shakuhachi'].includes(lead.name);
      if (key !== undefined) this.#hit(s, lead.name, key, at, { gain: lead.gain, pan: lead.pan ?? 0, wet: 0.26, long: long * step * 0.94 + (blown ? 0 : 0.4), bend: blown && long > 3 ? -0.9 : 0 });
    }
  }
  /**
   * 「夜」。1 拍 126 の、生のバンド。サックスが歌う 8 小節、トランペットが歌う 8 小節、ピアノだけになる 4 小節で 1 回り。
   * level（0 から 6）が上がるほど、ギター、弦、金管、ハモりが加わる。
   */
  #win(s: Stage, beat: number, straight: number, level: number, step: number) {
    const bar = Math.floor(beat / 16) % 20;
    const i = beat % 16;
    const at = straight + (i % 2 ? step * 0.16 : 0); // 裏を少し遅らせて、跳ねさせる
    const [rise, rest] = [bar > 7 && bar < 16, bar > 15];
    const place = bar % 8;
    const part = rise ? RISE : NIGHT;
    const [from, root, notes] = part[place]!.findLast(([one]) => one <= i)!;
    const fill = (place === 7 || bar === 19) && i > 9;

    if (rest) { if (i === 4 || i === 12) this.#drum(s, 37, at, 0.4); if (i % 4 === 0) this.#drum(s, 42, at, 0.7, 0.3); } else {
      if ((bar % 2 ? [0, 6, 10] : [0, 7, 10]).includes(i)) this.#drum(s, 36, at, i ? 1.2 : 1.5);
      if (!fill && (i === 4 || i === 12)) this.#drum(s, 38, at, 0.62);
      if (!fill && [7, 9, 15].includes(i)) this.#drum(s, 38, at, 0.07 + level * 0.008);
      if (rise) { if (i % 4 === 0 || i % 4 === 2) this.#drum(s, 51, at, i % 4 ? 0.5 : 0.75, 0.35); } else if (i === 14) this.#drum(s, 46, at, 1.7, 0.3); else this.#drum(s, 42, at, [2.3, 1, 1.7, 1.1][i % 4]!, 0.3);
    }
    // 変わり目は、タムを高いほうから低いほうへ
    if (fill) this.#drum(s, [38, 38, 48, 48, 45, 41][i - 10]!, at, 0.45 + (i - 10) * 0.05, (12 - i) * 0.12);
    if (i === 0 && (bar === 0 || bar === 8)) this.#hit(s, 'crash', 49, at, { gain: 0.4, pan: -0.3 });

    if (rest) { if (i === from) this.#hit(s, 'bass', root + 69, at, { gain: 0.42, long: step * 7 }); } else {
      for (const [one, long, up, power] of BASS) if (one === i) this.#hit(s, 'bass', root + 69 + (up === 7 && rise && place === 4 ? 6 : up), at, { gain: 0.5 * power, long: step * long, wet: 0.03 });
      // 次の小節の根っこへ、半音ずらして入る
      if (i === 15 && place % 2) this.#hit(s, 'bass', part[(place + 1) % 8]![0]![1] + 70, at, { gain: 0.3, long: step * 0.8, wet: 0 });
    }

    if (rest ? i === from : [0, 3, 6, 10].includes(i)) this.#chord(s, 'piano', notes, at, { gain: rest ? 0.42 : i ? 0.3 : 0.38, long: rest ? 1.8 : step * (i === 0 ? 2.6 : i === 10 ? 4 : 1.6), pan: -0.2 });
    // 抜けるところは、ピアノが和音をくずして、少しずつ大きくなる
    if (rest && i % 2 === 0) this.#hit(s, 'piano', notes[[0, 2, 1, 3][i / 2 % 4]!]! + 81, at, { gain: 0.22 + (beat % 64) * 0.003, pan: 0.2, wet: 0.3 });
    if (level > 0 && !rest && [2, 3, 6, 9, 11, 14].includes(i)) this.#chord(s, 'guitar', notes.slice(1), at, { gain: i % 4 === 2 ? 0.2 : 0.13, long: step * 0.7, pan: 0.5, wet: 0.06 });
    if (level > 1 && (rise || rest) && i === from) this.#chord(s, 'strings', notes.map((note) => note + 12), at, { gain: 0.13, long: step * (part[place]!.length > 1 ? 7.5 : 15.5), wet: 0.35 });
    if (level > 2 && !rest && (i === 3 || (i === 10 && place % 2))) this.#chord(s, 'brass', notes.map((note) => note + 12), at, { gain: i === 3 ? 0.17 : 0.2, long: step * (i === 3 ? 1.1 : 3.2), pan: 0.15, wet: 0.2 });

    if (rest) return;
    for (const [one, long, note] of (rise ? SOAR : HOOK)[place]!) if (one === i) {
      const sing: Play = { gain: 0.52, long: long * step * 0.94, wet: 0.26, bend: long > 3 ? -0.9 : 0 };
      this.#hit(s, rise ? 'trumpet' : 'sax', note + 69, at, sing);
      // 高い手なら、和音の中の近い音で、もう 1 本が支える
      const under = notes.map((near) => near + 12).filter((near) => near < note - 2).at(-1);
      if (level > 1 && rise && under !== undefined) this.#hit(s, 'sax', under + 69, at, { ...sing, gain: 0.26, pan: 0.3 });
      if (level > 3 && !rise) this.#hit(s, 'trumpet', note + 69, at, { ...sing, gain: 0.2, pan: -0.3 });
    }
  }

  // ---- 流局の曲 ----
  /** 1 拍 76 の、ピアノ、コントラバス、ブラシの 3 人。あがりの曲と同じ和音と節を、うんとゆっくり弾く */
  #draw(s: Stage, beat: number, straight: number, step: number) {
    const bar = Math.floor(beat / 16);
    const i = beat % 16;
    const at = straight + (i % 2 ? step * 0.3 : 0);
    const [from, root, notes] = NIGHT[bar % 8]!.findLast(([one]) => one <= i)!;
    const brush = (key: number, gain: number, pan = 0) => this.#hit(s, 'brush', key, at, { gain, pan, wet: 0.2, loose: 0.012 });
    if (i === from) this.#chord(s, 'piano', notes, at, { gain: 0.34, long: 2.4, wet: 0.25 }); else if (i === 10) this.#chord(s, 'piano', notes.slice(1), at, { gain: 0.2, long: 0.8, wet: 0.25 });
    if (i === 0 || i === 10) brush(36, i ? 0.22 : 0.34);
    if (i === 4 || i === 12) brush(38, 0.42);
    if (i % 8 === 0) brush(40, 0.7, 0.2);
    if (i % 4 === 0 || i % 8 === 7) brush(51, i % 4 ? 0.26 : 0.38, 0.35);
    if (i === from || i === 11) this.#hit(s, 'upright', root + 69, at, { gain: i === 11 ? 0.42 : 0.62, long: step * (i === 11 ? 3 : 6), wet: 0.1 });
    // 8 小節弾いたら、8 小節は和音だけで休む
    for (const [one, long, note] of bar % 16 < 8 ? HOOK[bar % 8]! : []) if (one === i) this.#hit(s, 'piano', note + 69, at, { gain: 0.72, long: 0.6 + long * step, pan: 0.15, wet: 0.3, loose: 0.02 });
  }

  // ---- 立直の曲 ----
  /**
   * 1 拍 160。和太鼓と生の太鼓の上で、三味線と箏が同じ節を弾く。
   * heat（1 から 4）が上がると、和太鼓と拍子木と震える弦だけだったところに、太鼓と低音、箏と三味線、金管と尺八が入る。
   */
  #reach(s: Stage, beat: number, at: number, heat: number, step: number) {
    const bar = Math.floor(beat / 16) % 8;
    const i = beat % 16;
    const root = [-24, -24, -23, -24, -24, -24, -28, -29][bar]! + 69;
    const last = bar === 7;
    const taiko = (gain: number, key = 43, pan = 0) => this.#hit(s, 'taiko', key, at, { gain, pan, wet: 0.35 });
    // 弦は、根っこと 5 度で、ずっと細かく震えている
    if (i === 0) for (const [n, note] of [root, root + 7, root + 12].entries()) this.#hit(s, 'tremolo', note, at, { gain: 0.16 + heat * 0.02, long: step * 15.5, pan: (n - 1) * 0.5, wet: 0.3 });
    if (heat < 2) {
      if (i === 0 || i === 3) taiko(i ? 0.4 : 0.7);
      if (i % 8 === 4) this.#drum(s, 76, at, 0.22, 0.3);
      return;
    }
    if (i === 0 || i === 6 || i === 11) taiko(i ? 0.5 : 0.8, i === 6 ? 52 : 43, i === 6 ? 0.35 : -0.2);
    if (last && i > 11) taiko(0.45 + (i - 12) * 0.1, i % 2 ? 52 : 43, i % 2 ? 0.4 : -0.4);
    if (i === 0 || i === 3 || i === 10) this.#drum(s, 36, at, i ? 0.85 : 1.1);
    if (i === 4 || i === 12) this.#drum(s, 38, at, 0.55);
    if (heat > 2 && [7, 9, 15].includes(i)) this.#drum(s, 38, at, 0.1);
    if (i % 2 === 0) this.#drum(s, 42, at, i % 4 ? 1.5 : 2.2, 0.3); else if (heat > 3) this.#drum(s, 42, at, 0.9, 0.3);
    if (i === 0 && (bar === 0 || (heat > 3 && bar === 4))) this.#hit(s, 'crash', 49, at, { gain: 0.38, pan: -0.3 });
    // 低音は、馬が駆けるように刻む
    if (i % 4 !== 1) this.#hit(s, 'bass', root + (i === 6 ? 12 : i === 14 ? 1 : 0), at, { gain: i % 4 ? 0.34 : 0.46, long: step * 0.85, wet: 0.02 });
    if (heat > 2) for (const [from, note] of KOTO) if (from === beat % 32) {
      this.#hit(s, 'koto', note + 69, at, { gain: 0.5, pan: 0.3, wet: 0.3, bend: from % 8 ? 0 : -0.7 });
      this.#hit(s, 'shamisen', note + 45, at, { gain: 0.42, pan: -0.3, wet: 0.12 });
    }
    if (heat > 3 && (i === 3 || i === 6 || i === 14)) this.#chord(s, 'brass', bar === 2 ? [-11, -7, -4, 1] : bar > 5 ? [-16, -9, -4, 0] : [-12, -9, -5, 0], at, { gain: 0.2, long: step * 1.3, wet: 0.2 });
    if (heat > 3 && i === 0 && (bar === 2 || bar === 6)) this.#hit(s, 'shakuhachi', bar === 2 ? 74 : 77, at, { gain: 0.34, long: step * 24, wet: 0.5, bend: -1.6 });
  }
}
