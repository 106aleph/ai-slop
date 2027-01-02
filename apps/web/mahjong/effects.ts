// 演出の効果音。どれも録音は使わず、波を計算して 1 本の音に焼いておく。
// 鳴らすときは、焼いた音を 1 つ流すだけなので、何十種類に増やしても、画面は重くならない。
// 同じ場面に何通りか用意して、続けて同じ音にならないようにする。場面との対応は cues.ts にある。

export const RATE = 32_000;
/** 440 Hz から半音でいくつ離れているか */
const hertz = (note: number) => 440 * 2 ** (note / 12);
/** 時刻と高さの組。あいだは、なめらかにつなぐ */
type Curve = readonly (readonly [at: number, value: number])[];
interface Tone {
  at?: number; length: number; gain?: number; attack?: number;
  wave?: 'saw' | 'square' | 'sine';
  /** 高さ（ヘルツ）の動き。時刻は、鳴りはじめてから */
  pitch: Curve;
  /** 少しずつずらして重ねる声（100 で半音） */
  cents?: readonly number[];
  /** 震えの深さ（割合）と速さ */
  sway?: readonly [depth: number, rate: number];
  /** こもり具合。高い音を削る高さの動き */
  dull?: Curve; ring?: number; thin?: number; drive?: number;
  /** 小さくならずに保つ割合。0 なら、鳴った瞬間から消えていく */
  hold?: number;
}
interface Hiss { at?: number; length: number; gain?: number; attack?: number; band: Curve; ring?: number; kind?: 'band' | 'low' | 'high' }

/** 1 つの音を書きこむところ */
export class Tape {
  readonly data: Float32Array<ArrayBuffer>;
  #seed: number;
  constructor(seconds: number, seed: number) { this.data = new Float32Array(Math.ceil(seconds * RATE)); this.#seed = seed * 7919 + 17; }
  /** -1 から 1 のでたらめ。同じ音は、いつも同じに焼ける */
  #dice() { let n = this.#seed; n ^= n << 13; n ^= n >>> 17; n ^= n << 5; this.#seed = n; return n / 2 ** 31; }
  /** 動きを、1 粒ずつの値にほどく */
  #trace(curve: Curve, count: number) {
    const out = new Float32Array(count);
    let i = 0;
    for (let k = 0; k < curve.length; k++) {
      const [from, low] = curve[k]!;
      const next = curve[k + 1];
      const end = next ? Math.min(count, Math.round(next[0] * RATE)) : count;
      const step = next ? (next[1] / low) ** (1 / Math.max(1, (next[0] - from) * RATE)) : 1;
      for (let value = low; i < end; i++) { out[i] = value; value *= step; }
    }
    return out;
  }
  #shape(i: number, count: number, attack: number, hold: number) { const t = i / count; return Math.min(1, i / attack) * (t < hold ? 1 : Math.exp(-6.5 * (t - hold) / (1 - hold))) * Math.min(1, (count - i) / 160); }
  /** 高い音や低い音を削りながら、重ねる */
  #pour(wave: Float32Array, at: number, gain: number, attack: number, hold: number, cut: Float32Array, ring: number, kind: 'band' | 'low' | 'high', drive = 0) {
    const from = Math.round(at * RATE);
    const count = Math.min(wave.length, this.data.length - from);
    const k = 1 / ring;
    const quick = Math.max(1, attack * RATE);
    let [a, b, g, d] = [0, 0, 0, 0];
    for (let i = 0; i < count; i++) {
      if (i % 16 === 0) { g = Math.tan(Math.PI * Math.min(0.45, cut[i]! / RATE)); d = 1 / (1 + g * (g + k)); }
      const x = wave[i]!;
      const v = d * (a + g * (x - b));
      const low = b + g * v;
      a = 2 * v - a; b = 2 * low - b;
      let y = kind === 'low' ? low : kind === 'band' ? v * k : x - k * v - low;
      if (drive) y = Math.tanh(y * drive);
      this.data[from + i]! += y * gain * this.#shape(i, count, quick, hold);
    }
  }
  tone({ at = 0, length, gain = 0.3, attack = 0.002, wave = 'saw', pitch, cents = [0], sway, dull = [[0, 9000]], ring = 0.8, thin = 0, drive = 0, hold = 0 }: Tone) {
    const count = Math.ceil(length * RATE);
    const mixed = new Float32Array(count);
    const height = this.#trace(pitch, count);
    if (sway) { const [depth, rate] = sway; for (let i = 0; i < count; i++) height[i]! *= 1 + depth * Math.min(1, i / (0.12 * RATE)) * Math.sin((i / RATE) * rate * Math.PI * 2); }
    for (const [n, cent] of cents.entries()) {
      const shift = 2 ** (cent / 1200) / RATE;
      let phase = n * 0.37 % 1;
      for (let i = 0; i < count; i++) {
        const step = height[i]! * shift;
        phase += step;
        if (phase >= 1) phase -= 1;
        if (wave === 'sine') { mixed[i]! += Math.sin(phase * Math.PI * 2); continue; }
        // 角を少し丸めて、耳障りな折り返しを減らす
        const edge = (p: number) => { if (p < step) { const x = p / step; return x + x - x * x - 1; } if (p > 1 - step) { const x = (p - 1) / step; return x * x + x + x + 1; } return 0; };
        const saw = 2 * phase - 1 - edge(phase);
        if (wave === 'saw') mixed[i]! += saw; else { const half = (phase + 0.5) % 1; mixed[i]! += saw - (2 * half - 1 - edge(half)); }
      }
    }
    const fair = 1 / Math.sqrt(cents.length);
    let [slow, last] = [0, 0];
    const r = thin ? Math.exp(-2 * Math.PI * thin / RATE) : 0;
    for (let i = 0; i < count; i++) { let x = mixed[i]! * fair; if (thin) { slow = r * (slow + x - last); last = x; x = slow; } mixed[i] = x; }
    this.#pour(mixed, at, gain, attack, hold, this.#trace(dull, count), ring, 'low', drive);
  }
  hiss({ at = 0, length, gain = 0.3, attack = 0.002, band, ring = 1, kind = 'band' }: Hiss) {
    const count = Math.ceil(length * RATE);
    const wave = Float32Array.from({ length: count }, () => this.#dice());
    this.#pour(wave, at, gain * (kind === 'band' ? 2.2 : 1), attack, 0, this.#trace(band, count), ring, kind);
  }
  /** 鐘。ratio が整数なら澄んで、ずれていると金物になる */
  bell(note: number, at = 0, length = 0.6, gain = 0.25, ratio = 3.5, deep = 2.4) {
    const from = Math.round(at * RATE);
    const count = Math.min(Math.ceil(length * RATE), this.data.length - from);
    const step = hertz(note) * Math.PI * 2 / RATE;
    for (let i = 0; i < count; i++) { const t = i / count; this.data[from + i]! += Math.sin(i * step + deep * Math.exp(-9 * t) * Math.sin(i * step * ratio)) * gain * this.#shape(i, count, 30, 0); }
  }

  // ---- よく使う音の形 ----
  /** キュイン。高いところから一瞬で落ちて、跳ね上がる */
  cry(at: number, from: number, to: number, rise: number, length: number, gain = 0.3, sway: readonly [number, number] = [0.02, 13]) {
    this.tone({ at, length, gain, pitch: [[0, from * 5], [0.014, from], [rise, to], [length, to]], cents: [-15, -6, 5, 14], sway, dull: [[0, Math.max(1500, from * 2)], [rise, Math.min(8000, to * 2.4)]], ring: 4, thin: 500, drive: 2.6, hold: 0.5 });
  }
  /** ピッ。機械の、明るい短い音 */
  pip(note: number, at: number, length = 0.09, gain = 0.22) { this.tone({ at, length, gain, wave: 'square', pitch: [[0, hertz(note)]], cents: [-5, 6], dull: [[0, 9000], [length, 4000]], hold: 0.55 }); this.bell(note + 12, at, length * 2.5, gain * 0.5, 2, 1.2); }
  /** ドン。下がる低音と、皮の鳴る音 */
  thud(at: number, gain = 0.8, deep = 50, length = 0.5) { this.tone({ at, length, gain, wave: 'sine', pitch: [[0, deep * 4.2], [0.06, deep * 1.5], [length, deep * 0.8]], drive: 1.8 }); this.hiss({ at, length: 0.07, gain: gain * 0.6, band: [[0, 2600], [0.07, 600]] }); }
  /** ドーン。割れて、尾を引く */
  blast(at: number, gain = 0.7, length = 1.1) { this.thud(at, gain, 42, length); this.tone({ at, length: length * 0.4, gain: gain * 0.35, pitch: [[0, 190], [length * 0.3, 42]], drive: 5, dull: [[0, 3000], [length * 0.4, 300]] }); this.hiss({ at, length, gain: gain * 0.75, band: [[0, 7000], [length, 200]], kind: 'low' }); }
  /** シュッ。ふくらんで、消える */
  swish(at: number, length: number, from: number, to: number, gain = 0.5) { this.hiss({ at, length, gain, attack: length * 0.45, band: [[0, from], [length * 0.6, to], [length, from]], ring: 1.8 }); }
  /** ガシャン。重い金物 */
  clank(at: number, gain = 0.5, note = 0, length = 0.5) { for (const [i, ratio] of [1, 1.51, 2.27, 3.13, 4.41].entries()) this.bell(note - 3 + 12 * Math.log2(ratio), at, length / (1 + i * 0.25), gain * 0.32, 1.41, 3.2); this.hiss({ at, length: 0.06, gain: gain * 0.9, band: [[0, 4200], [0.06, 1500]] }); this.thud(at, gain * 0.55, 62, 0.22); }
  /** 厚い和音 */
  chord(notes: readonly number[], at: number, length: number, gain = 0.16, hold = 0.25) { for (const note of notes) this.tone({ at, length, gain, pitch: [[0, hertz(note)]], cents: [-13, -4, 5, 12], dull: [[0, 8500], [length, 1300]], ring: 1.1, hold }); }
  /** キラキラ。鐘を、細かく並べる */
  glitter(notes: readonly number[], at: number, gap: number, gain = 0.13, length = 0.45) { for (const [i, note] of notes.entries()) this.bell(note, at + i * gap, length, gain); }
  /** ブルルル。機械が震える */
  buzz(at: number, length: number, gain = 0.4, pitch = 58) { this.tone({ at, length, gain, wave: 'square', pitch: [[0, pitch]], cents: [-20, 0, 24], dull: [[0, 1500]], ring: 2, drive: 3, hold: 0.85 }); for (let t = 0; t < length; t += 0.036) this.hiss({ at: at + t, length: 0.02, gain: gain * 0.5, band: [[0, 1900]], ring: 2 }); }
  /** ピロリロ。2 つ以上の高さを、細かく行き来する */
  trill(notes: readonly number[], at: number, length: number, gain = 0.14, gap = 0.036) { for (let t = 0, i = 0; t < length; t += gap, i++) this.tone({ at: at + t, length: gap * 1.25, gain, wave: 'square', pitch: [[0, hertz(notes[i % notes.length]!)]], dull: [[0, 9000]], hold: 0.7 }); }
}

interface Patch { readonly seconds: number; /** 何通りあるか */ readonly ways: number; readonly draw: (tape: Tape, way: number) => void }
const patch = (seconds: number, ways: number, draw: Patch['draw']): Patch => ({ seconds, ways, draw });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const MAJOR = [0, 4, 7, 12, 16, 19, 24, 28, 31, 36];
const WA = [0, 1, 5, 7, 8, 12, 13, 17, 19, 20, 24];

export const EFFECTS = {
  // ---- 局の流れ ----
  // ヒュイーン、ピロリン
  開局: patch(1.3, 3, (s, way) => { s.swish(0, 0.45, 500, [5200, 3800, 6400][way]!, 0.4); s.tone({ length: 0.42, gain: 0.1, pitch: [[0, 220], [0.4, 1320]], cents: [-8, 8], attack: 0.2, hold: 0.8 }); for (const [i, note] of [[15, 19, 22, 27], [15, 22, 19, 27], [10, 15, 22, 31]][way]!.entries()) s.pip(note, 0.4 + i * 0.085, i === 3 ? 0.3 : 0.08, 0.2); }),
  できる: patch(0.6, 3, (s, way) => { const notes = [[19, 24], [22, 27], [15, 19, 24]][way]!; for (const [i, note] of notes.entries()) s.pip(note, i * 0.075, i === notes.length - 1 ? 0.2 : 0.06, 0.2); }),
  チー: patch(0.6, 2, (s, way) => { s.swish(0, 0.16, 1500, 6500, 0.5); s.cry(0.07, 700, way ? 1760 : 1568, 0.05, 0.28, 0.24); s.clank(0.08, 0.3, 12, 0.25); }),
  ポン: patch(0.7, 2, (s, way) => { s.thud(0, 0.7, 70, 0.3); s.thud(0.11, 0.8, way ? 62 : 84, 0.3); s.cry(0.11, 620, way ? 2093 : 1865, 0.06, 0.4, 0.27); }),
  カン: patch(1.4, 2, (s, way) => { for (const i of range(4)) s.clank(i * 0.075, 0.3 + i * 0.1, i * 3 + way * 2, 0.35); s.blast(0.3, 0.75); s.cry(0.32, 440, way ? 2637 : 2349, 0.16, 0.9, 0.3, [0.03, 15]); }),
  北抜き: patch(0.8, 2, (s, way) => { s.swish(0, 0.3, 700, 4200, 0.5); s.glitter([27, 31, 34, 39].map((note) => note + way * 2), 0.1, 0.05, 0.16); }),
  // キラーン
  ドラ: patch(1.3, 3, (s, way) => { s.swish(0, 0.22, 2500, 9000, 0.3); s.glitter([[24, 31, 36, 43], [27, 31, 39, 46], [22, 29, 34, 41]][way]!, 0.1, 0.055, 0.2, 0.9); s.cry(0.1, 1200, 3136, 0.05, 0.4, 0.12); }),
  聴牌: patch(1.1, 3, (s, way) => { for (const [i, note] of [[12, 15, 19, 24], [12, 19, 17, 24], [7, 12, 19, 24]][way]!.entries()) s.pip(note, i * 0.09, i === 3 ? 0.34 : 0.08, 0.2); s.glitter([36, 43], 0.3, 0.07, 0.14, 0.6); s.thud(0, 0.35, 60, 0.25); }),
  // 立直した人の番。歯車が回るように、少しだけ待たせる
  待つ: patch(0.6, 4, (s, way) => { if (way === 3) { s.buzz(0, 0.22, 0.26); return; } for (const i of range(3 + way)) s.clank(i * (0.085 - way * 0.012), 0.16 + i * 0.05, 14 + i * 2, 0.1); s.thud(0.2, 0.5, 55, 0.3); }),
  流局: patch(1.9, 3, (s, way) => { for (const [i, note] of [[7, 5, 3, -2], [12, 8, 5, 0], [3, 7, 2, -5]][way]!.entries()) s.tone({ at: i * 0.2, length: i === 3 ? 1.1 : 0.24, gain: 0.2, wave: 'square', pitch: i === 3 ? [[0, hertz(note)], [0.3, hertz(note)], [1.1, hertz(note - 4)]] : [[0, hertz(note)]], cents: [-9, 9], dull: [[0, 3800], [0.9, 900]], hold: 0.5 }); s.hiss({ at: 0.6, length: 1, gain: 0.2, attack: 0.1, band: [[0, 2400], [1, 300]] }); s.thud(0.62, 0.5, 46, 0.6); }),
  途中流局: patch(1.3, 2, (s, way) => { for (const i of range(3)) s.tone({ at: i * 0.19, length: 0.15, gain: 0.2, wave: 'square', pitch: [[0, way ? 392 : 466]], cents: [-22, 0, 22], dull: [[0, 3200]], hold: 0.8 }); s.clank(0.58, 0.55, -7, 0.6); }),

  // ---- 知らせ ----
  // 先に少しだけ漏れる知らせ。絵ごとに違う。太鼓は付けない
  糸: patch(1.3, 1, (s) => { s.tone({ length: 1.2, gain: 0.16, pitch: [[0, 1320], [0.5, 2794], [1.2, 2794]], cents: [-7, 7], sway: [0.012, 9], thin: 900, attack: 0.1, hold: 0.5 }); s.bell(41, 0.5, 0.8, 0.14); }),
  蛍: patch(1.3, 1, (s) => { for (const [i, note] of [31, 36, 34, 39, 43].entries()) { s.bell(note, i * 0.16, 0.5, 0.18); s.pip(note - 12, i * 0.16, 0.04, 0.07); } }),
  流れ星: patch(1.3, 1, (s) => { s.tone({ length: 0.6, gain: 0.18, pitch: [[0, 4186], [0.55, 740]], cents: [-9, 9], attack: 0.04, thin: 700, hold: 0.6 }); s.glitter([43, 39, 36, 31, 27, 24, 19], 0.06, 0.07, 0.13); }),
  蝶: patch(1.3, 1, (s) => { s.trill([27, 31, 34, 31], 0, 0.55, 0.09, 0.05); s.cry(0.55, 980, 2489, 0.09, 0.6, 0.17); }),
  霜: patch(1.3, 1, (s) => { for (const i of range(14)) s.bell(38 + (i * 7) % 11, i * 0.045, 0.28, 0.1, 1.41, 1.8); s.hiss({ length: 0.9, gain: 0.14, attack: 0.3, band: [[0, 5200], [0.9, 9500]], ring: 2 }); }),
  提灯: patch(1.7, 1, (s) => { for (const i of range(4)) { s.pip([12, 15, 19, 24][i]!, i * 0.14, 0.11, 0.2); s.thud(i * 0.14, 0.3 + i * 0.08, 70, 0.2); } s.cry(0.6, 740, 2960, 0.1, 0.95, 0.28, [0.02, 15]); }),
  障子: patch(1.7, 1, (s) => { s.clank(0, 0.6, 2, 0.3); s.clank(0.2, 0.75, 7, 0.3); s.swish(0.35, 0.3, 700, 7000, 0.5); s.cry(0.6, 590, 2637, 0.12, 0.95, 0.28, [0.025, 12]); }),
  虹の橋: patch(1.9, 1, (s) => { s.glitter(MAJOR.map((note) => note + 12), 0, 0.055, 0.17); s.trill([27, 31, 34, 39], 0.55, 0.75, 0.1); s.cry(0.58, 780, 3136, 0.1, 1, 0.24, [0.02, 15]); }),

  // ---- 立直 ----
  // レバーを引く。ギギギギ、とためる
  引き金: patch(0.5, 2, (s, way) => { for (const i of range(7)) s.clank(i * 0.056, 0.12 + i * 0.035, 7 + i * (way ? 2 : 1.4), 0.09); s.tone({ length: 0.43, gain: 0.2, pitch: [[0, 110], [0.42, 880]], cents: [-14, 0, 14], attack: 0.3, hold: 0.9, drive: 2, dull: [[0, 700], [0.42, 6000]] }); }),
  一人め: patch(1.6, 2, (s, way) => { s.clank(0, 0.7, way ? -2 : 0, 0.7); s.chord([-9, 3, 10, 15], 0.02, 0.9, 0.11); s.trill([27, 34], 0.5, 0.4, 0.09); }),
  二人め: patch(1.7, 2, (s, way) => { for (const at of [0, 0.16]) { s.blast(at, 0.6, 0.6); s.chord((at ? [-4, 3, 8, 15] : [-9, -2, 3, 10]).map((note) => note + way), at, 0.9, 0.1); } s.trill([27, 31, 36], 0.55, 0.6, 0.1); }),
  三人め: patch(1.9, 2, (s, way) => { s.tone({ length: 1.5, gain: 0.2, pitch: range(9).map((i) => [i * 0.19, i % 2 ? 1250 : way ? 740 : 830] as const), cents: [-10, 10], dull: [[0, 5000]], hold: 0.8 }); for (const i of range(3)) s.blast(i * 0.15, 0.5 + i * 0.1, 0.6); }),

  // ---- あがった瞬間。キュキュキュイーンに、高さごとの音を重ねる ----
  // ピロリロリン、ピーン
  当たり満貫: patch(2, 2, (s, way) => { for (const [i, note] of (way ? [15, 22, 19, 27, 31] : [15, 19, 22, 27, 34]).entries()) s.pip(note, i * 0.085, i === 4 ? 0.5 : 0.075, 0.2); s.glitter(MAJOR.map((note) => note + 15), 0.5, 0.05, 0.14); }),
  // ブルルル、と台が震えて、和音が 2 つ
  当たり跳満: patch(2.2, 2, (s, way) => { s.buzz(0, 0.5, 0.35); for (const i of range(3)) s.chord([-9, 3, 7, 10, 15].map((note) => note + i * (way ? 3 : 2)), 0.5 + i * 0.16, i === 2 ? 1 : 0.15, 0.12); s.trill([27, 31, 34, 39], 1, 0.8, 0.1); }),
  // プシュー、ガシャン。大きな仕掛けが落ちてくる
  当たり倍満: patch(2.5, 2, (s, way) => { s.hiss({ length: 0.5, gain: 0.5, attack: 0.02, band: [[0, 6500], [0.5, 3000]] }); s.tone({ at: 0.05, length: 0.42, gain: 0.16, pitch: [[0, 1400], [0.42, 160]], cents: [-12, 12], hold: 0.8 }); s.clank(0.48, 1, -9, 1); s.blast(0.48, 0.8, 1.2); s.buzz(0.7, 0.5, 0.25, way ? 65 : 52); for (const [i, note] of [15, 19, 22, 27, 31, 34].entries()) s.pip(note, 1.25 + i * 0.07, i === 5 ? 0.5 : 0.07, 0.19); }),
  // ファンファンファン。警報のあと、駆け上がる
  当たり三倍満: patch(3, 2, (s, way) => { s.tone({ length: 1.3, gain: 0.24, pitch: range(8).map((i) => [i * 0.19, i % 2 ? 1320 : way ? 660 : 740] as const), cents: [-12, 0, 12], dull: [[0, 5600]], hold: 0.85, drive: 1.5 }); for (const i of range(6)) s.thud(i * 0.19, 0.5, 52, 0.18); s.blast(1.25, 0.9, 1.4); s.chord([-9, -2, 3, 7, 10, 15], 1.25, 1.5, 0.11); s.glitter([...MAJOR, ...MAJOR.map((note) => note + 5)].map((note) => note + 10), 1.3, 0.05, 0.12); }),
  // 静かな鐘が 1 つ。そのあと、全部が鳴る
  当たり役満: patch(3.6, 2, (s, way) => { s.bell(27, 0, 1, 0.3, 2, 1); s.bell(34, 0.06, 1, 0.2, 2, 1); s.tone({ at: 0.3, length: 0.6, gain: 0.25, pitch: [[0, 110], [0.58, 1760]], cents: [-15, -5, 5, 15], attack: 0.5, hold: 0.95, drive: 2, dull: [[0, 600], [0.58, 8000]] }); s.blast(0.92, 1, 1.8); for (const [i, root] of (way ? [0, 5, 7, 12] : [0, 3, 5, 12]).entries()) s.chord([-9, 3, 7, 10, 15].map((note) => note + root), 0.92 + i * 0.3, i === 3 ? 1.5 : 0.28, 0.11, 0.5); s.trill([27, 31, 34, 39, 43], 1.9, 1.3, 0.1); s.buzz(0.95, 0.8, 0.2); }),
  叩き直し: patch(1, 4, (s, way) => { s.blast(0, 0.8, 0.8); s.clank(0.01, 0.5, way * 3 - 4, 0.5); s.cry(0.05, 520 * 1.08 ** way, 2093 * 1.08 ** way, 0.07, 0.5, 0.22); }),
  // プツン
  暗転: patch(0.5, 2, (s, way) => { s.tone({ length: 0.22, gain: 0.3, wave: 'square', pitch: [[0, way ? 3200 : 2400], [0.2, 48]], cents: [0, 30] }); s.hiss({ length: 0.08, gain: 0.6, band: [[0, 5000]], kind: 'high' }); s.thud(0.02, 0.5, 40, 0.4); }),

  // ---- 点数を見せるまで ----
  // ゴゴゴ、とためる。終わりは、呼ぶ側の時刻に合わせる
  ため: patch(1.5, 3, (s, way) => { s.tone({ length: 1.45, gain: 0.18, pitch: [[0, 82], [1.4, [660, 880, 740][way]!]], cents: [-16, -5, 7, 15], attack: 1.1, hold: 0.95, dull: [[0, 400], [1.4, 7000]], ring: 2, drive: 1.6 }); for (let t = 0, gap = 0.2, i = 0; t < 1.38; t += gap, gap = Math.max(0.04, gap * 0.84), i++) s.pip([3, 7, 0][way]! + i, t, 0.035, 0.06 + t * 0.08); s.buzz(0.9, 0.5, 0.14); }),
  // ガコン
  板: patch(1, 3, (s, way) => { s.swish(0, 0.16, 500, 3200, 0.5); s.clank(0.1, 0.85, [-5, -2, -9][way]!, 0.6); s.cry(0.16, 660, [1976, 2217, 2489][way]!, 0.06, 0.4, 0.18); }),
  最後の牌: patch(0.9, 3, (s, way) => { s.thud(0, 0.7, 58, 0.35); s.glitter([[27, 34, 39], [31, 36, 43], [24, 31, 39]][way]!, 0.02, 0.045, 0.2, 0.7); }),
  // ピロン。役が増えるたびに、1 段ずつ上がる。way は、いくつめの役か
  役: patch(0.9, 8, (s, way) => { const up = [0, 2, 4, 5, 7, 9, 11, 12][way]!; for (const [i, note] of [12, 16, 19, 24].slice(way < 3 ? 1 : 0).entries()) s.pip(note + up, i * 0.05, 0.05 + i * 0.03, 0.17); s.clank(0, 0.35 + way * 0.04, up - 5, 0.3); if (way > 4) s.trill([24 + up, 28 + up], 0.22, 0.3, 0.08); }),
  // ドギューン。way は、届いた高さ
  昇格: patch(1.5, 5, (s, way) => { s.tone({ length: 0.5, gain: 0.3, pitch: [[0, 2400 + way * 300], [0.09, 130], [0.5, 46]], cents: [-18, 0, 18], drive: 4, dull: [[0, 7000], [0.5, 700]] }); s.blast(0.06, 0.6 + way * 0.07); s.glitter(MAJOR.slice(0, 5 + way).map((note) => note + 12 + way * 2), 0.14, 0.045, 0.16); if (way > 1) s.buzz(0.15, 0.4, 0.2); if (way > 2) s.trill([27 + way, 34 + way], 0.5, 0.7, 0.1); }),
  // ジャジャーン。way は、点数の名前の高さ
  発表: patch(2.2, 5, (s, way) => { s.chord([-9, -2, 3, 7].map((note) => note + way), 0, 0.16, 0.13, 0.6); s.chord([-9, 3, 7, 10, 15].map((note) => note + way + (way > 2 ? 2 : 0)), 0.17, 1.4, 0.13, 0.35); s.clank(0.17, 0.6, way * 2 - 9, 0.9); s.glitter(MAJOR.map((note) => note + 15 + way), 0.3, 0.05 - way * 0.004, 0.12 + way * 0.01); if (way > 2) s.trill([27, 31, 34, 39].map((note) => note + way), 0.6, 1.1, 0.09); }),
  // 点が回っているあいだ。way で、少しずつ高くなる
  数える: patch(0.12, 6, (s, way) => s.pip(15 + [0, 2, 4, 7, 9, 12][way]!, 0, 0.045, 0.2)),
  // チーン、ジャラッ
  数え終わり: patch(1.4, 3, (s, way) => { const up = [0, 2, -2][way]!; s.bell(24 + up, 0, 1.2, 0.28, 2, 1.6); s.bell(31 + up, 0.05, 1.2, 0.22, 2, 1.6); s.clank(0, 0.5, 7 + up, 0.4); for (const i of range(16)) s.bell(40 + (i * 5) % 9, 0.1 + i * 0.03, 0.09, 0.09, 1.41, 2.5); }),
  // 満貫に届かない手にも、小さなごほうび
  小さな勝ち: patch(1.1, 3, (s, way) => { for (const [i, note] of [[15, 19, 22, 27], [10, 15, 19, 22], [19, 15, 22, 27]][way]!.entries()) s.pip(note, i * 0.095, i === 3 ? 0.3 : 0.085, 0.19); }),
  // ヒュー、ドーン、パラパラ
  花火: patch(1.7, 5, (s, way) => { const high = [2100, 1700, 2600, 1900, 2350][way]!; s.tone({ length: 0.34, gain: 0.07, wave: 'sine', pitch: [[0, high * 0.5], [0.34, high]], sway: [0.02, 18], attack: 0.1, hold: 0.8 }); s.blast(0.36, [0.55, 0.7, 0.5, 0.65, 0.6][way]!, 0.8); for (const i of range(10 + way * 3)) s.hiss({ at: 0.5 + ((i * 0.618) % 1) * 0.9, length: 0.025, gain: 0.3, band: [[0, 3800 + (i * 1370) % 4200]], ring: 3 }); if (way % 2) s.glitter([31, 36, 39, 43, 48], 0.45, 0.06, 0.1); }),
  // 曲が始まったあとの、合いの手
  合いの手: patch(1.1, 5, (s, way) => { if (way === 0) s.trill([27, 31, 34, 39], 0, 0.7, 0.11); else if (way === 1) { for (const i of range(3)) s.cry(i * 0.15, 620, 2093, 0.05, 0.14, 0.22); s.cry(0.45, 620, 2637, 0.07, 0.55, 0.22); } else if (way === 2) s.glitter([...MAJOR].reverse().map((note) => note + 12), 0, 0.06, 0.16); else if (way === 3) { s.buzz(0, 0.35, 0.25); s.pip(31, 0.4, 0.3, 0.2); } else { for (const i of range(6)) s.pip(i % 2 ? 27 : 31, i * 0.085, 0.06, 0.18); } }),

  // ---- あがり牌ごと。いちばん大きな動きが 0.5 秒のところに来る ----
  // ゴゴゴ、ドギャーン。竜が昇る
  發: patch(1.8, 2, (s, way) => { s.buzz(0, 0.5, 0.25, 44); s.cry(0.48, 220, way ? 1320 : 1175, 0.35, 1.2, 0.36, [0.05, 9]); s.blast(0.5, 0.8); s.glitter(WA.map((note) => note + 14), 0.6, 0.06, 0.12); }),
  // ファー、ピーン
  白: patch(1.8, 2, (s, way) => { s.tone({ length: 1.5, gain: 0.13, pitch: [[0, 880]], cents: [-702, -12, 9, 498, 702], attack: 0.45, hold: 0.5, dull: [[0, 1200], [0.5, 7000], [1.5, 2000]] }); s.bell(way ? 34 : 31, 0.5, 1.2, 0.3, 2, 0.9); s.glitter([39, 43, 46, 51], 0.55, 0.08, 0.14, 0.7); }),
  // ブォーン、ドン。撃つ音は sound.ts の beam が出す
  中: patch(1.8, 2, (s, way) => { s.trill([3, 10, 15], 0, 0.45, 0.12); s.blast(0.5, 0.9, 1.1); s.cry(0.5, 520, way ? 2793 : 2489, 0.05, 1, 0.26, [0.05, 24]); }),
  東: patch(1.8, 2, (s, way) => { s.chord((way ? [-9, -2, 3] : [-14, -2, 3]), 0, 0.5, 0.1, 0.8); s.chord([-9, 3, 7, 10, 15], 0.5, 1.2, 0.13); s.clank(0.5, 0.7, -12, 1.2); }),
  南: patch(1.8, 2, (s, way) => { s.tone({ length: 0.55, gain: 0.2, pitch: [[0, 200], [0.5, 1400]], cents: [-20, 20], attack: 0.3, hold: 0.9, drive: 3 }); s.blast(0.5, 0.85, 1.2); for (const i of range(20)) s.hiss({ at: 0.5 + i * 0.05, length: 0.03, gain: 0.35, band: [[0, 1800 + (i * 977) % 4000]], ring: 3 }); s.cry(0.52, 440, way ? 1760 : 1976, 0.1, 0.7, 0.22); }),
  西: patch(1.8, 2, (s, way) => { s.swish(0, 0.6, 400, 2600, 0.6); for (const [i, note] of (way ? [27, 24, 20, 19, 15, 12] : [31, 27, 24, 20, 19, 15]).entries()) { s.bell(note, 0.45 + i * 0.1, 0.7, 0.2, 2, 1.6); s.pip(note - 12, 0.45 + i * 0.1, 0.05, 0.09); } }),
  // キン、と凍って、割れる
  北: patch(1.8, 2, (s, way) => { for (const i of range(9)) s.bell(30 + i * 1.7, i * 0.05, 0.3, 0.12, 1.41, 2); s.bell(way ? 41 : 44, 0.48, 1, 0.3, 1.41, 1); for (const i of range(22)) s.bell(36 + (i * 7) % 17, 0.55 + i * 0.028, 0.14, 0.12, 2.76, 2); s.hiss({ at: 0.5, length: 0.5, gain: 0.5, band: [[0, 9000], [0.5, 4000]] }); }),
  一萬: patch(1.8, 2, (s, way) => { for (const i of range(4)) s.thud(i * 0.125, 0.45 + i * 0.1, 60 + i * 5, 0.25); s.blast(0.5, 0.9, 0.9); s.chord(way ? [-9, -2, 3, 8] : [-9, -4, 3, 8], 0.5, 0.9, 0.12); s.clank(0.5, 0.5, 0, 0.8); }),
  // カラカラ、ガチャン。回る輪が止まる
  一筒: patch(1.8, 2, (s, way) => { for (let t = 0, i = 0, gap = 0.035; t < 0.48; t += gap, gap *= 1.12, i++) s.clank(t, 0.2, 12 + (i % 2) * (way ? 5 : 4), 0.07); s.clank(0.5, 0.9, 0, 0.7); for (const [i, note] of [15, 22, 27, 34].entries()) s.pip(note, 0.6 + i * 0.08, i === 3 ? 0.4 : 0.07, 0.19); }),
  // クワァ、と鳴いて、羽ばたく
  一索: patch(1.8, 2, (s, way) => { for (const i of range(4)) s.swish(i * 0.12, 0.15, 500, 2200, 0.4); s.tone({ at: 0.46, length: 0.8, gain: 0.24, pitch: [[0, 1400], [0.1, way ? 2600 : 2350], [0.35, 1700], [0.8, 2200]], cents: [-20, 20], sway: [0.06, 21], thin: 700, drive: 2, hold: 0.4 }); s.glitter(WA.slice(3).map((note) => note + 15), 0.6, 0.055, 0.14); }),
  赤五: patch(1.8, 2, (s, way) => { for (const i of range(5)) { s.swish(i * 0.095, 0.1, 2000, 8000, 0.45); s.pip(15 + i * (way ? 2 : 3), i * 0.095, 0.05, 0.15); } s.blast(0.5, 0.8); s.chord([3, 7, 10, 15, 19], 0.5, 1, 0.11); s.trill([27, 31, 34, 39], 0.7, 0.8, 0.09); }),
  // シャキン、ドドン
  萬子: patch(1.6, 3, (s, way) => { s.hiss({ at: 0.28, length: 0.25, gain: 0.7, attack: 0.1, band: [[0, 3000], [0.2, 10_000]], ring: 2 }); for (const note of [38, 43.3, 47.7]) s.bell(note - way * 2, 0.42, 0.9, 0.12, 1.41, 0.8); s.thud(0.5, 0.8, 55, 0.4); s.thud(0.66, 0.9, 48, 0.5); }),
  筒子: patch(1.6, 3, (s, way) => { s.tone({ length: 0.5, gain: 0.14, pitch: [[0, 330], [0.48, 1320]], cents: [-8, 8], attack: 0.3, hold: 0.9 }); s.glitter([[24, 31, 36, 43], [27, 34, 39, 46], [22, 29, 34, 41]][way]!, 0.48, 0.07, 0.24, 0.8); s.clank(0.5, 0.55, 5, 0.4); }),
  索子: patch(1.6, 3, (s, way) => { for (const i of range(5)) s.tone({ at: i * 0.1, length: 0.14, gain: 0.2, wave: 'square', pitch: [[0, 620 * 1.09 ** (i + way)], [0.03, 480 * 1.09 ** (i + way)]], dull: [[0, 2800]], ring: 3 }); s.blast(0.5, 0.6, 0.7); s.cry(0.5, 700, [1976, 2217, 2349][way]!, 0.06, 0.5, 0.2); }),

  // ---- 点数の名前の演出。動きの時刻は ranks.ts にある ----
  // 満貫。ポロロロ、と花が開いていく
  桜: patch(1.1, 3, (s, way) => { const notes = [[3, 8, 10, 15, 20, 22, 27, 32], [3, 7, 10, 15, 19, 22, 27, 31], [-2, 3, 8, 10, 15, 20, 22, 27]][way]!; for (const [i, note] of notes.entries()) { s.bell(note + 12, i * 0.115, 0.5, 0.2, 3, 1.5); s.pip(note, i * 0.115, 0.05, 0.08); } s.swish(0, 1, 1800, 7500, 0.25); }),
  // ファーン、ハラハラ
  満開: patch(2, 3, (s, way) => { const up = [0, 2, -2][way]!; s.blast(0, 0.6, 0.9); s.chord([-9, 3, 7, 10, 15].map((note) => note + up), 0, 1.3, 0.13, 0.3); s.cry(0.02, 780, 2637 * 2 ** (up / 12), 0.07, 0.6, 0.16); for (const i of range(22)) s.bell(44 + up - (i * 5) % 17, 0.15 + i * 0.07, 0.4, 0.1, 2, 1); }),
  // 跳満。ザバッ、と水から出る
  鯉: patch(0.9, 4, (s, way) => { s.hiss({ length: 0.4, gain: 0.7, band: [[0, 900], [0.1, 3800], [0.4, 1400]] }); s.thud(0, 0.6, 62, 0.3); s.cry(0.04, 420, 1480 * 1.12 ** way, 0.14, 0.5, 0.24, [0.04, 11]); for (const i of range(7)) s.tone({ at: 0.18 + i * 0.07, length: 0.06, gain: 0.13, wave: 'sine', pitch: [[0, 900 + (i * 431 + way * 170) % 1300], [0.05, 1700 + (i * 431) % 1300]] }); }),
  // ギュイーン、ドン。滝を跳び越える
  滝越え: patch(1.7, 2, (s, way) => { s.blast(0, 0.8, 1); s.cry(0, 330, way ? 2637 : 2349, 0.3, 1.3, 0.34, [0.035, 14]); s.trill([27, 31, 34, 39].map((note) => note + way * 2), 0.35, 0.8, 0.1); s.hiss({ length: 1.3, gain: 0.25, attack: 0.1, band: [[0, 5000], [1.3, 1500]] }); }),
  // ドボーン、ポチャン
  着水: patch(1.5, 2, (s, way) => { s.blast(0, 0.8, 0.7); s.hiss({ length: 0.9, gain: 0.7, attack: 0.02, band: [[0, 4800], [0.9, 500]] }); for (const i of range(12)) s.tone({ at: 0.25 + i * 0.085, length: 0.07, gain: 0.16, wave: 'sine', pitch: [[0, 700 + (i * 617 + way * 300) % 1500], [0.06, 1500 + (i * 617) % 1500]] }); s.clank(0, 0.4, -5, 0.6); }),
  // 倍満。ゴオオオ、と寄せてくる。山は 1.9 秒
  大波: patch(1.95, 2, (s, way) => { s.hiss({ length: 1.95, gain: 0.8, attack: 1.7, band: [[0, 200], [1.8, 2600]], kind: 'low' }); s.tone({ length: 1.95, gain: 0.26, pitch: [[0, 41], [1.9, way ? 165 : 147]], cents: [-20, -6, 8, 19], attack: 1.6, hold: 0.95, drive: 3, dull: [[0, 250], [1.9, 4200]], ring: 1.6 }); for (let t = 0.2, gap = 0.3; t < 1.85; t += gap, gap = Math.max(0.07, gap * 0.82)) s.thud(t, 0.2 + t * 0.2, 48, 0.2); }),
  // ドッパーン
  激突: patch(2.3, 2, (s, way) => { s.blast(0, 1, 1.6); s.blast(0.1, 0.7, 1.2); s.hiss({ length: 1.9, gain: 0.8, attack: 0.01, band: [[0, 8500], [1.9, 600]], kind: 'low' }); s.chord([-21, -9, -2, 3, 7, 10].map((note) => note + way * 2), 0, 1.5, 0.12); s.cry(0.05, 300, way ? 2093 : 1865, 0.12, 1.1, 0.26, [0.05, 10]); s.buzz(0.25, 0.6, 0.2, 46); }),
  // シュワアア
  引き波: patch(1.7, 2, (s, way) => { s.hiss({ length: 1.6, gain: 0.5, attack: 0.25, band: [[0, 5200], [1.6, 700]] }); for (const i of range(26)) s.bell(38 + (i * 11 + way * 4) % 15, 0.1 + i * 0.05, 0.12, 0.05 + (i % 3) * 0.02, 1.41, 1.2); s.tone({ length: 1.5, gain: 0.1, pitch: [[0, 330], [1.5, 82]], cents: [-12, 12], attack: 0.1, hold: 0.4 }); }),
  // 三倍満。明かりが落ちて、低い声が、少しずつせり上がる。山は 2.5 秒
  日食: patch(2.5, 2, (s, way) => { s.tone({ length: 2.5, gain: 0.24, pitch: [[0, 55], [1.3, 55], [2.48, 220]], cents: way ? [-702, -11, 12, 702] : [-1200, -11, 12, 498], attack: 1.2, hold: 0.95, drive: 2, dull: [[0, 300], [2.48, 5000]], ring: 1.8 }); for (const i of range(5)) { s.thud(i * 0.5, 0.5 + i * 0.08, 44, 0.35); s.bell(-9 + i, i * 0.5, 0.5, 0.15, 1.41, 3); } s.trill([15, 16, 22], 1.8, 0.66, 0.08, 0.045); }),
  // カッ。光の輪が、いちどに開く
  皆既: patch(2.6, 2, (s, way) => { s.bell(-9, 0, 2.5, 0.35, 1.41, 3.5); s.blast(0, 0.9, 1.5); s.cry(0, 1100, way ? 3520 : 3136, 0.04, 1.3, 0.24, [0.015, 17]); s.chord([-21, -9, 3, 10, 15, 22], 0, 1.9, 0.1, 0.3); s.glitter(WA.map((note) => note + 22), 0.15, 0.09, 0.13, 0.9); }),
  // グオオオ。体をうならせて、回る
  竜: patch(1.7, 3, (s, way) => { const low = [1, 0.84, 1.19][way]!; s.tone({ length: 1.5, gain: 0.34, pitch: [[0, 70 * low], [0.35, 190 * low], [0.9, 150 * low], [1.5, 60 * low]], cents: [-38, -14, 0, 17, 41], sway: [0.09, 23], attack: 0.08, hold: 0.55, drive: 5, dull: [[0, 700], [0.35, 3600], [1.5, 500]], ring: 2.6 }); s.swish(0, 0.9, 400, 3000, 0.5); s.swish(0.6, 0.9, 500, 2400, 0.4); s.cry(0.3, 500 * low, 1760 * low, 0.25, 0.9, 0.16, [0.06, 12]); }),
  // 役満。カカカカ、と牌が集まってくる。山は 2.2 秒
  集まる牌: patch(2.2, 2, (s, way) => { for (let t = 0, gap = 0.2, i = 0; t < 2.1; t += gap, gap = Math.max(0.032, gap * 0.93), i++) { s.clank(t, 0.12 + t * 0.1, 7 + (i * (way ? 5 : 7)) % 19, 0.09); if (i % 3 === 0) s.pip(3 + i * 0.8, t, 0.05, 0.05 + t * 0.06); } s.tone({ length: 2.18, gain: 0.24, pitch: [[0, 55], [2.16, way ? 1760 : 1568]], cents: [-17, -5, 6, 16], attack: 1.8, hold: 0.96, drive: 2, dull: [[0, 300], [2.16, 8500]], ring: 2 }); }),
  // ドーン、ファンファーレ。金の翼が開く
  金の翼: patch(3.2, 2, (s, way) => { s.blast(0, 1, 1.8); s.clank(0, 0.9, -12, 1.4); for (const [i, root] of (way ? [0, 0, 5, 7, 12] : [0, 0, 3, 5, 12]).entries()) s.chord([-9, 3, 7, 10, 15].map((note) => note + root), [0, 0.18, 0.3, 0.55, 0.8][i]!, i === 4 ? 2 : 0.24, 0.12, 0.5); s.cry(0.02, 620, 3136, 0.1, 0.9, 0.2, [0.02, 15]); for (const i of range(4)) s.swish(0.1 + i * 0.32, 0.34, 500, 3400, 0.35); s.glitter([...MAJOR, ...MAJOR.map((note) => note + 5)].map((note) => note + 15), 0.85, 0.065, 0.12, 0.7); }),
  // ズドン、シャラララ。光が立つ
  光の柱: patch(1.8, 3, (s, way) => { s.blast(0, 0.8, 1); s.blast(0.3, 0.8, 1); s.tone({ length: 1.5, gain: 0.17, pitch: [[0, 220], [0.25, 880 * [1, 1.122, 0.89][way]!]], cents: [-702, -9, 9, 498], attack: 0.03, hold: 0.5, dull: [[0, 8000], [1.5, 2500]] }); s.glitter(MAJOR.map((note) => note + 19 + way * 2), 0.1, 0.07, 0.15, 0.7); s.trill([31, 34, 39, 43], 0.4, 0.9, 0.08); }),

  // ---- 悪い知らせと、終わり ----
  // ガーン、ヒュウウ
  放銃: patch(1.9, 3, (s, way) => { s.chord([[-21, -15, -9, -3], [-20, -14, -8, -2], [-22, -15, -10, -3]][way]!, 0, 1.1, 0.15); s.blast(0, 0.7); for (const i of range(14)) s.bell(28 + (i * 7) % 19, 0.03 + i * 0.022, 0.16, 0.13, 2.76, 2.2); s.tone({ at: 0.5, length: 1.2, gain: 0.16, pitch: [[0, 660], [1.2, 110]], cents: [-15, 15], sway: [0.04, 6], attack: 0.1, hold: 0.4 }); }),
  ダブロン: patch(2, 2, (s, way) => { for (const at of [0.4, 0.56]) s.cry(at, 560, at > 0.5 ? 2794 : way ? 2093 : 2349, 0.06, at > 0.5 ? 1 : 0.15, 0.3, [0.03, 15]); s.trill([15, 22], 0, 0.38, 0.1, 0.03); for (const at of [1.2, 1.35]) s.clank(at, 0.6, at > 1.3 ? 3 : -2, 0.5); }),
  三家和: patch(3.1, 2, (s, way) => { for (const i of range(6)) s.pip([0, 3, 7, 12, 15, 19][i]! + way, i * 0.22, 0.14, 0.17); s.blast(1.35, 0.9, 1.2); s.tone({ at: 1.5, length: 0.95, gain: 0.2, pitch: [[0, 1760], [0.95, 82]], cents: [-18, 0, 18], hold: 0.9, drive: 2 }); s.clank(2.45, 0.9, -14, 0.6); }),
  // 終局。way は、0 が 1 位
  終局: patch(3, 4, (s, way) => { const songs = [[3, 7, 10, 15, 10, 15, 19], [3, 7, 10, 7, 10, 15], [3, 5, 7, 3], [3, 2, 0, -5]][way]!; for (const [i, note] of songs.entries()) { const end = i === songs.length - 1; s.chord(way === 3 ? [note - 12, note] : [note - 12, note, note + 7], i * 0.14, end ? 1.3 : 0.15, 0.13, 0.5); s.pip(note + 12, i * 0.14, end ? 0.5 : 0.1, 0.12); } if (way === 0) { s.blast(0.84, 0.8, 1.3); s.glitter([...MAJOR, ...MAJOR].map((note, i) => note + 12 + (i > 9 ? 3 : 0)), 0.9, 0.06, 0.13); } }),
} satisfies Record<string, Patch>;
export type Effect = keyof typeof EFFECTS;

/** 1 つの音を焼く。どの音も、聞こえる大きさをそろえる。飛び出したところは、丸めて押さえる */
export function bake(name: Effect, way: number): Float32Array<ArrayBuffer> {
  const { seconds, draw } = EFFECTS[name];
  const tape = new Tape(seconds, way + 1);
  draw(tape, way);
  const { data } = tape;
  const size = Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
  let top = 0;
  for (let i = 0; i < data.length; i++) { data[i] = Math.tanh(data[i]! * 0.24 / size); top = Math.max(top, Math.abs(data[i]!)); }
  for (let i = 0; i < data.length; i++) data[i]! *= 0.9 / top;
  return data;
}
