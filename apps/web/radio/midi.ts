// 流している曲を、標準 MIDI ファイルにする。ほかの音楽ソフトで開ける。
import type { Commit } from '../shared/github.ts';
import { compose, PARTS, type Kind } from './score.ts';

const BEAT = 480;
// 音の種類（General MIDI の番号）
const VOICES: Record<(typeof PARTS)[Kind]['part'] | 'pad' | 'bass', number> = { lead: 80, pluck: 27, bell: 14, wood: 12, organ: 19, pad: 89, bass: 38 };
const DRUMS = { kick: 36, snare: 38, hat: 42 };
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const numberOf = (pitch: string) => 12 * (Number(pitch.slice(1)) + 1) + STEPS[pitch[0]!]!;
/** 7 ビットずつ、大きいほうから */
export function variable(n: number, 後ろ: number[] = []): number[] { return n < 128 && !後ろ.length ? [n] : n ? variable(n >>> 7, [(n & 127) | (後ろ.length ? 128 : 0), ...後ろ]) : 後ろ; }
const four = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const letters = (text: string) => [...new TextEncoder().encode(text)];

interface Mark { at: number; bytes: number[] }
function track(name: string, marks: Mark[]): number[] {
  // 同じ時刻なら、音色を決めて、止めて、鳴らす順。つながった同じ高さの音が、消えてしまわないように
  let [行き先, 手, 前, 束, 皿]: [number, any, number, any[], number[]] = [1, 0, 0, [], []];
  for (;;) switch (行き先) {
    case 1: 束 = marks.toSorted((a, b) => a.at - b.at || (a.bytes[0]! >= 192 ? 0 : a.bytes[0]!) - (b.bytes[0]! >= 192 ? 0 : b.bytes[0]!)); 手 = letters(name); 行き先 = 2; break;
    case 2: 皿 = [0, 255, 3, ...variable(手.length), ...手]; 手 = 0; 行き先 = 3; break;
    case 3: 行き先 = 手 === 束.length ? 5 : 4; break;
    case 4: 皿.push(...variable(束[手].at - 前), ...束[手].bytes); 前 = 束[手++].at; 行き先 = 3; break;
    case 5: 皿.push(0, 255, 47, 0); return [...letters('MTrk'), ...four(皿.length), ...皿];
  }
}

export function toMidi(commits: readonly Commit[], from: number, bars: number, tempo: number): Uint8Array<ArrayBuffer> {
  const parts = new Map<string, Mark[]>();
  const note = (part: string, channel: number, key: number, start: number, length: number, loud: number) => {
    const marks = parts.get(part) ?? [];
    parts.set(part, marks);
    const at = Math.round(start * BEAT);
    // 同じ音をもう一度たたくときは、前の音をそこで止める
    const before = marks.findLast(({ bytes }) => bytes[0] === 128 + channel && bytes[1] === key);
    if (before && before.at > at) before.at = at;
    marks.push({ at, bytes: [144 + channel, key, Math.round(loud * 110)] }, { at: Math.max(at + 1, Math.round((start + length) * BEAT)), bytes: [128 + channel, key, 0] });
  };
  const channels = Object.keys(VOICES);
  const chosen = commits.slice(from, from + bars);
  const words: Mark[] = [{ at: 0, bytes: [255, 81, 3, ...four(Math.round(60_000_000 / tempo)).slice(1)] }];
  for (const [i, commit] of chosen.entries()) {
    const { kind, melody, bass, chord, drums } = compose(commit, from + i);
    const { part } = PARTS[kind];
    const title = letters(commit.title.slice(0, 80));
    words.push({ at: i * 4 * BEAT, bytes: [255, 6, ...variable(title.length), ...title] });
    for (const { pitch, beat, length, loud } of melody) note(part, channels.indexOf(part), numberOf(pitch), i * 4 + beat, length, loud);
    for (const { pitch, beat, length, loud } of bass) note('bass', channels.indexOf('bass'), numberOf(pitch), i * 4 + beat, length, loud);
    for (const pitch of chord) note('pad', channels.indexOf('pad'), numberOf(pitch), i * 4, 3.8, 0.4);
    for (const { beat, drum } of drums) note('drums', 9, DRUMS[drum], i * 4 + beat, 0.1, 0.7);
  }
  const tracks = [track('スロップ放送局', words), ...[...parts].map(([part, marks]) => track(part, part === 'drums' ? marks : [{ at: 0, bytes: [192 + channels.indexOf(part), VOICES[part as keyof typeof VOICES]] }, ...marks]))];
  return new Uint8Array([...letters('MThd'), ...four(6), 0, 1, 0, tracks.length, BEAT >> 8, BEAT & 255, ...tracks.flat()]);
}
