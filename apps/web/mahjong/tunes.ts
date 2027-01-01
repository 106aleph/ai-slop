// あがりの曲の楽譜。手の高さで 3 つに分けて、それぞれ 2 曲を代わりばんこに流す。「夜」だけは music.ts に直接書いてある。
// 1 小節は 16 に割る。和音は名前で、旋律は「高さ 長さ」を並べて書く（_ は休み）。どの小節も、長さを足すと 16 になる。
import type { Name } from './band.ts';

type Where = 'A' | 'B' | 'C';
/** 伴奏の 1 人分。hits は 1 文字が 16 分 1 つで、数字は強さ。低音だけは、r 根っこ、t 3 度、5 5 度、8 上の根っこ、a 次の根っこの半音下 */
export interface Part { readonly name: Name; readonly key?: number; readonly hits: string; readonly gain: number; readonly in: string; readonly long?: number; readonly up?: number; readonly pan?: number; readonly wet?: number; /** この手の高さから加わる */ readonly from?: number }
export interface Section { readonly where: Where; readonly chords: readonly string[]; readonly tune: readonly string[]; readonly leads: readonly { readonly name: Name; readonly gain: number; readonly up?: number; readonly pan?: number; readonly from?: number; /** 同じ節ではなく、すぐ下の和音の音を弾く */ readonly under?: boolean }[] }
export interface Tune { readonly name: string; readonly tempo: number; readonly loud: number; /** 裏の遅れ（16 分いくつ分か） */ readonly swing: (i: number) => number; readonly fill: 'kit' | 'taiko'; readonly form: readonly Section[]; readonly parts: readonly Part[] }

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (word: string) => LETTERS[word[0]!]! + (word[1] === '#' ? 1 : word[1] === 'b' ? -1 : 0);
/** 根っこから数えた、和音の音 */
const SHAPES: Record<string, readonly number[]> = { maj9: [4, 7, 11, 14], m9: [3, 7, 10, 14], m6: [3, 7, 9, 12], 9: [4, 7, 10, 14], 13: [4, 9, 10, 14], sus: [5, 7, 10, 12], m7b5: [3, 6, 10, 12], '7b9': [4, 7, 10, 13], m: [0, 3, 7, 12], '': [0, 4, 7, 12] };
/** 和音の名前から、低音（33 から 44）と、真ん中に集めた 4 つの音 */
export function chordOf(name: string) {
  const [, top, shape] = /^([A-G][#b]?)(.*)$/.exec(name)!;
  const low = pitch(top!);
  const steps = SHAPES[shape!]!;
  const fold = (note: number) => 53 + ((note - 53) % 12 + 12) % 12;
  const notes = [...new Set(steps.map((step) => fold(low + step)))].sort((a, b) => a - b);
  // 3 つの音の和音は、いちばん下を 1 オクターブ上にも重ねる
  if (notes.length < 4) notes.push(notes[0]! + 12);
  return { root: 33 + ((low - 33) % 12 + 12) % 12, notes, third: steps.find((step) => step > 2 && step < 6)!, fifth: shape === 'm7b5' ? 6 : 7 };
}
/** 旋律の 1 小節を、[いくつめから, 長さ, MIDI の番号] にほどく */
export function melodyOf(bar: string) {
  const words = bar.split(' ');
  const notes: (readonly [from: number, long: number, key: number])[] = [];
  let from = 0;
  for (let n = 0; n < words.length; n += 2) { const [word, long] = [words[n]!, Number(words[n + 1])]; if (word !== '_') notes.push([from, long, 12 * (Number(word.at(-1)) + 1) + pitch(word)]); from += long; }
  return { notes, total: from };
}

const straight = () => 0;
/** ふつうの手。歩くような 4 拍子のジャズ */
const WALK: Tune = {
  name: '散歩', tempo: 152, loud: 0.5, swing: (i) => i % 4 === 2 ? 0.6 : 0, fill: 'kit',
  form: [
    { where: 'A', leads: [{ name: 'sax', gain: 0.5 }], chords: ['Fmaj9', 'Dm9', 'Gm9', 'C13', 'Am9', 'D7b9', 'Gm9', 'C13'], tune: ['C5 4 A4 2 C5 4 D5 2 C5 4', 'A4 2 F4 4 _ 2 A4 4 C5 4', 'D5 6 Bb4 2 _ 2 G4 2 Bb4 4', 'E5 4 D5 2 C5 4 A4 2 G4 4', 'C5 6 E5 2 _ 2 G5 6', 'F#5 4 Eb5 2 C5 4 A4 2 C5 4', 'Bb4 4 D5 2 F5 4 A5 2 G5 4', 'E5 2 _ 2 C5 2 D5 2 _ 8'] },
    { where: 'B', leads: [{ name: 'trumpet', gain: 0.45 }, { name: 'sax', gain: 0.24, pan: 0.3, from: 1, under: true }], chords: ['Bbmaj9', 'Bbm6', 'Fmaj9', 'D9', 'Gm9', 'C7b9', 'Fmaj9 Dm9', 'Gm9 C13'], tune: ['D5 8 F5 4 A5 4', 'G5 6 F5 2 Db5 8', 'C5 4 E5 2 G5 6 A5 4', 'F#5 4 E5 4 D5 2 C5 6', 'Bb4 2 D5 2 F5 4 A5 8', 'G5 2 E5 2 Db5 4 C5 2 Bb4 6', 'A4 4 C5 2 F5 6 E5 2 D5 2', 'D5 4 Bb4 4 G4 2 _ 6'] },
    { where: 'C', leads: [{ name: 'piano', gain: 0.62, pan: 0.15 }], chords: ['Fmaj9', 'D7b9', 'Gm9', 'C13'], tune: ['A5 2 C6 2 A5 2 F5 2 E5 4 C5 4', '_ 2 F#5 2 A5 2 C6 2 Eb6 4 D6 4', 'D6 2 Bb5 2 A5 2 G5 2 F5 4 D5 4', 'E5 2 G5 2 A5 2 Bb5 2 D6 4 _ 4'] },
  ],
  parts: [
    { name: 'upright', hits: 'r...t...5...a...', gain: 0.4, long: 3.6, in: 'ABC', wet: 0.08 },
    { name: 'kit', key: 51, hits: '8...9.5.8...9.5.', gain: 0.75, in: 'ABC', pan: 0.35 },
    { name: 'kit', key: 42, hits: '....9.......9...', gain: 1.3, in: 'ABC', pan: -0.3 },
    { name: 'brush', key: 38, hits: '....8.....3.8..2', gain: 0.5, in: 'AB' },
    { name: 'kit', key: 36, hits: '5.........4.....', gain: 0.7, in: 'AB' },
    { name: 'piano', hits: '......7.........8.....5.......6.', gain: 0.4, long: 1.8, in: 'AB', pan: -0.25 },
    { name: 'guitar', hits: '4...7...4...7...', gain: 0.24, long: 1.4, up: 12, in: 'BC', pan: 0.45, from: 1 },
  ],
};
/** ふつうの手。波打ちぎわのボサノヴァ */
const SHORE: Tune = {
  name: '海風', tempo: 138, loud: 0.5, swing: straight, fill: 'kit',
  form: [
    { where: 'A', leads: [{ name: 'sax', gain: 0.42 }], chords: ['Cm9', 'F13', 'Bbmaj9', 'Gm9', 'Am7b5', 'D7b9', 'Gm9', 'G7b9'], tune: ['G5 6 F5 2 Eb5 6 D5 2', 'D5 10 C5 2 A4 4', 'F5 6 D5 2 Bb4 8', '_ 4 A4 2 Bb4 2 D5 8', 'Eb5 6 D5 2 C5 6 Bb4 2', 'F#5 6 Eb5 2 D5 8', 'D5 6 Bb4 2 A4 8', '_ 4 B4 2 D5 2 F5 4 Ab5 4'] },
    { where: 'B', leads: [{ name: 'shakuhachi', gain: 0.4 }, { name: 'piano', gain: 0.4, up: 12, pan: 0.2 }], chords: ['Ebmaj9', 'D7b9', 'Gm9', 'C9', 'Cm9', 'F13', 'Bbmaj9', 'D7b9'], tune: ['G5 12 F5 4', 'F#5 6 A5 6 Eb5 4', 'D5 12 Bb4 4', 'E5 6 D5 2 Bb4 8', 'Eb5 6 G5 6 Bb5 4', 'A5 10 G5 2 D5 4', 'F5 8 D5 4 C5 4', 'C5 6 A4 2 F#4 8'] },
    { where: 'C', leads: [{ name: 'piano', gain: 0.6 }], chords: ['Cm9', 'F13', 'Bbmaj9', 'D7b9'], tune: ['_ 4 Eb5 4 G5 4 Bb5 4', 'A5 6 G5 2 D5 8', '_ 4 D5 4 F5 4 A5 4', 'F#5 6 Eb5 2 C5 8'] },
  ],
  parts: [
    { name: 'upright', hits: 'r.....5.5.....r.', gain: 0.4, long: 5, in: 'ABC', wet: 0.08 },
    { name: 'kit', key: 37, hits: '9.....8.....9.......8.....9.....', gain: 0.42, in: 'ABC', pan: -0.25 },
    { name: 'brush', key: 42, hits: '8.5.7.5.8.5.7.5.', gain: 1.6, in: 'ABC', pan: 0.3 },
    { name: 'kit', key: 36, hits: '7.....5.7.....5.', gain: 0.75, in: 'AB' },
    { name: 'guitar', hits: '8.....7...6.....7...8.....7...6.', gain: 0.3, long: 3, in: 'ABC', pan: 0.4, wet: 0.15 },
    { name: 'piano', hits: '....6.......7.......6.....5.....', gain: 0.3, long: 3, in: 'A', pan: -0.3, wet: 0.25 },
    { name: 'strings', hits: '7...............', gain: 0.13, long: 15.5, up: 12, in: 'B', wet: 0.35 },
  ],
};
/** 満貫から倍満。金管が走る、サンバ */
const PARADE: Tune = {
  name: '行列', tempo: 114, loud: 0.56, swing: straight, fill: 'kit',
  form: [
    { where: 'A', leads: [{ name: 'trumpet', gain: 0.46 }, { name: 'sax', gain: 0.3, up: -12, pan: 0.3 }], chords: ['Cm9', 'Fm9', 'Bb13', 'Ebmaj9', 'Abmaj9', 'Dm7b5', 'G7b9', 'Cm9 G7b9'], tune: ['_ 2 G5 1 _ 1 G5 2 Eb5 1 F5 3 G5 2 _ 1 C5 3', 'Ab5 3 G5 3 F5 2 Eb5 3 C5 5', '_ 2 F5 1 _ 1 F5 2 D5 1 Eb5 3 F5 2 _ 1 Bb4 3', 'G5 3 F5 3 Eb5 2 D5 3 Bb4 5', '_ 2 Eb5 1 _ 1 Eb5 2 C5 1 D5 3 Eb5 2 _ 1 G5 3', 'F5 3 Eb5 3 D5 2 C5 3 Ab4 5', 'B4 3 D5 3 F5 2 Ab5 3 G5 5', 'C5 6 _ 2 G5 2 F5 1 Eb5 1 D5 2 B4 2'] },
    { where: 'B', leads: [{ name: 'sax', gain: 0.48 }, { name: 'trumpet', gain: 0.24, pan: -0.3, from: 3, under: true }], chords: ['Fm9', 'Bb13', 'Ebmaj9', 'Abmaj9', 'Dm7b5', 'G7b9', 'Cm9', 'G7b9'], tune: ['C5 4 Eb5 4 G5 6 Ab5 2', 'G5 4 F5 4 D5 8', 'Bb4 4 D5 4 F5 6 G5 2', 'Eb5 4 C5 4 G4 8', 'F5 3 Ab5 3 C6 6 Bb5 2 Ab5 2', 'G5 3 F5 3 D5 2 B4 8', 'Eb5 3 G5 3 C6 10', 'B5 3 Ab5 3 G5 2 F5 3 D5 5'] },
    { where: 'C', leads: [], chords: ['Cm9', 'Cm9', 'Fm9', 'G7b9'], tune: ['_ 16', '_ 16', '_ 16', '_ 16'] },
  ],
  parts: [
    { name: 'bass', hits: 'r..55..rr..55..a', gain: 0.5, long: 1.6, in: 'AB', wet: 0.03 },
    { name: 'kit', key: 36, hits: '9..67..79..67..7', gain: 1.25, in: 'ABC' },
    { name: 'kit', key: 42, hits: '7496749674967496', gain: 1.9, in: 'ABC', pan: 0.3 },
    { name: 'kit', key: 37, hits: '9..8..9...8.8...', gain: 0.42, in: 'ABC', pan: -0.3 },
    { name: 'kit', key: 38, hits: '..2.9..2.2..9.23', gain: 0.45, in: 'AB' },
    { name: 'kit', key: 48, hits: '......7.........8.77....6.7.....', gain: 0.5, in: 'C', pan: 0.2 },
    { name: 'kit', key: 45, hits: '..7.....7.8.........7.....7.8...', gain: 0.55, in: 'C', pan: -0.2 },
    { name: 'kit', key: 76, hits: '..5...5..5...5..', gain: 0.22, in: 'C', pan: 0.5 },
    { name: 'piano', hits: '8..7..7.8.7..7..', gain: 0.36, long: 1.3, up: 12, in: 'AB', pan: -0.25 },
    { name: 'guitar', hits: '5.786.785.786.78', gain: 0.17, long: 0.7, in: 'ABC', pan: 0.5 },
    { name: 'brass', hits: '9..9..........7.', gain: 0.2, long: 1.2, up: 12, in: 'B', wet: 0.2 },
    { name: 'brass', hits: '............8.9.', gain: 0.18, long: 1.2, up: 12, in: 'A', wet: 0.2, from: 3 },
  ],
};
/** 三倍満から。弦と金管が昇っていく、夜明けの曲 */
const DAWN: Tune = {
  name: '夜明け', tempo: 148, loud: 0.56, swing: straight, fill: 'kit',
  form: [
    { where: 'A', leads: [{ name: 'trumpet', gain: 0.5 }], chords: ['Gmaj9', 'Asus', 'F#m9', 'Bm9', 'Em9', 'Asus', 'Dmaj9', 'D9'], tune: ['F#5 6 E5 2 D5 4 A4 4', 'E5 6 D5 2 E5 8', 'C#5 4 E5 4 A5 6 G#5 2', 'F#5 12 D5 2 E5 2', 'G5 6 F#5 2 E5 4 B4 4', 'D5 4 E5 4 G5 4 E5 4', 'F#5 10 A4 2 D5 2 E5 2', 'F#5 4 E5 4 C5 8'] },
    { where: 'B', leads: [{ name: 'trumpet', gain: 0.46 }, { name: 'strings', gain: 0.36, pan: -0.25 }, { name: 'sax', gain: 0.24, pan: 0.3, under: true }], chords: ['Gmaj9', 'A9', 'F#m9', 'Bm9', 'Bbmaj9', 'C9', 'Dmaj9', 'Dmaj9'], tune: ['B5 8 A5 4 F#5 4', 'C#5 4 E5 4 A5 8', 'A5 6 G#5 2 E5 4 C#5 4', 'D5 4 F#5 4 B5 8', 'D5 4 F5 4 A5 4 C6 4', 'Bb5 6 G5 2 E5 8', 'F#5 4 D5 4 A5 8', 'A5 12 _ 4'] },
    { where: 'C', leads: [{ name: 'piano', gain: 0.62 }], chords: ['Bm9', 'Gmaj9', 'Em9', 'Asus'], tune: ['F#5 4 D5 4 B4 4 D5 4', 'F#5 4 D5 4 B4 4 A4 4', 'G5 4 E5 4 B4 4 D5 4', 'E5 4 D5 4 E5 4 G5 4'] },
  ],
  parts: [
    { name: 'bass', hits: 'r.r.r.r.r.r.r.a.', gain: 0.46, long: 1.7, in: 'AB', wet: 0.03 },
    { name: 'bass', hits: 'r...............', gain: 0.46, long: 12, in: 'C' },
    { name: 'kit', key: 36, hits: '9.....7.8.......', gain: 1.35, in: 'AB' },
    { name: 'kit', key: 38, hits: '....9.......9...', gain: 0.66, in: 'AB' },
    { name: 'kit', key: 42, hits: '9.6.8.6.9.6.8.6.', gain: 1.9, in: 'A', pan: 0.3 },
    { name: 'kit', key: 51, hits: '9.6.8.6.9.6.8.6.', gain: 0.8, in: 'B', pan: 0.3 },
    { name: 'taiko', key: 43, hits: '9...............9.........6.7.8.', gain: 0.6, in: 'ABC', wet: 0.35 },
    { name: 'strings', hits: '8...............', gain: 0.17, long: 15.5, up: 12, in: 'ABC', wet: 0.35 },
    { name: 'piano', hits: '8.....7.....6...', gain: 0.34, long: 5, in: 'AB', pan: -0.2 },
    { name: 'brass', hits: '........................7.....9.', gain: 0.2, long: 1.6, up: 12, in: 'A', wet: 0.25 },
    { name: 'brass', hits: '9.....8.........', gain: 0.18, long: 4, up: 12, in: 'B', wet: 0.25 },
  ],
};
/** 三倍満から。和太鼓の上で、箏と三味線が暴れる */
const DRAGON: Tune = {
  name: '竜', tempo: 140, loud: 0.43, swing: straight, fill: 'taiko',
  form: [
    { where: 'A', leads: [{ name: 'koto', gain: 0.55, pan: 0.25 }, { name: 'shamisen', gain: 0.5, up: -24, pan: -0.25 }, { name: 'shakuhachi', gain: 0.18 }], chords: ['Dm', 'Bb', 'C', 'Dm', 'Gm', 'Bb', 'A7b9', 'Dm'], tune: ['D5 2 D5 1 F5 1 G5 2 A5 2 C6 2 A5 2 G5 2 F5 2', 'G5 3 F5 1 D5 4 _ 2 F5 2 D5 2 C5 2', 'C5 2 C5 1 D5 1 E5 2 G5 2 A5 2 G5 2 E5 2 D5 2', 'D5 4 A4 2 C5 2 D5 8', 'G5 2 G5 1 A5 1 Bb5 2 D6 2 C6 2 Bb5 2 A5 2 G5 2', 'F5 3 G5 1 Bb5 4 A5 2 G5 2 F5 2 D5 2', 'E5 3 F5 1 E5 2 C#5 2 A4 2 C#5 2 E5 2 G5 2', 'D5 4 A4 2 C5 2 D5 4 _ 4'] },
    { where: 'B', leads: [{ name: 'shakuhachi', gain: 0.46 }, { name: 'trumpet', gain: 0.34, pan: -0.2 }], chords: ['Bb', 'C', 'Am', 'Dm', 'Gm', 'C', 'A', 'A7b9'], tune: ['F5 8 D5 4 F5 4', 'G5 8 E5 4 C5 4', 'E5 6 C5 2 A4 8', 'D5 4 F5 4 A5 8', 'Bb5 8 A5 4 G5 4', 'E5 4 G5 4 C6 8', 'A5 6 G5 2 E5 4 C#5 4', 'E5 4 G5 4 Bb5 4 C#6 4'] },
    { where: 'C', leads: [{ name: 'shakuhachi', gain: 0.5 }], chords: ['Dm', 'Dm', 'Bb', 'A'], tune: ['D5 12 C5 4', 'A4 16', 'Bb4 8 D5 8', 'C#5 8 E5 8'] },
  ],
  parts: [
    { name: 'bass', hits: 'r.rr8.rrr.rr8.ra', gain: 0.44, long: 0.85, in: 'AB', wet: 0.02 },
    { name: 'taiko', key: 43, hits: '9..7..7.9..7..7.', gain: 0.48, in: 'ABC', pan: -0.2, wet: 0.35 },
    { name: 'taiko', key: 52, hits: '....8....6..8.6.....8..6.6..8.76', gain: 0.42, in: 'ABC', pan: 0.35, wet: 0.35 },
    { name: 'kit', key: 36, hits: '9..7..7.9.7.....', gain: 1.2, in: 'AB' },
    { name: 'kit', key: 38, hits: '....9..2.2..9..2', gain: 0.6, in: 'AB' },
    { name: 'kit', key: 42, hits: '9.5.7.5.9.5.7.5.', gain: 2.1, in: 'AB', pan: 0.3 },
    { name: 'kit', key: 76, hits: '....9.......9...', gain: 0.25, in: 'C', pan: 0.4 },
    { name: 'tremolo', hits: '8...............', gain: 0.17, long: 15.5, in: 'ABC', wet: 0.3 },
    { name: 'brass', hits: '9..9..9.........', gain: 0.2, long: 1.3, up: 12, in: 'AB', wet: 0.2 },
    { name: 'koto', hits: '....7...6...7.6.', gain: 0.2, long: 3, up: 24, in: 'B', pan: 0.4, wet: 0.3 },
  ],
};

/** 手の高さごとの曲。null は「夜」 */
const SHELVES: readonly (readonly (Tune | null)[])[] = [[WALK, SHORE], [null, PARADE], [DRAGON, DAWN]];
export const TUNES = SHELVES.flat().filter((tune) => tune !== null);
/** 満貫に届かない手、満貫から倍満、三倍満から上の、どの棚か */
export const shelfOf = (level: number) => level < 2 ? 0 : level < 5 ? 1 : 2;
/** count は、その棚から流した回数。同じ棚の曲を、順番に出す */
export const tuneFor = (level: number, count: number) => { const shelf = SHELVES[shelfOf(level)]!; return shelf[count % shelf.length]!; };
