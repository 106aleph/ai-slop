// コミットを楽譜にする。同じコミットからは、いつも同じ曲ができる。
import type { Commit } from '../shared/github.ts';

export const PARTS = {
  feat: { name: '新しい機能', part: 'lead' },
  fix: { name: '直したもの', part: 'pluck' },
  docs: { name: '文書', part: 'bell' },
  test: { name: '試験', part: 'wood' },
  other: { name: 'その他', part: 'organ' },
} as const;
export type Kind = keyof typeof PARTS;

export interface Note { pitch: string; beat: number; length: number; loud: number }
export interface Measure { kind: Kind; melody: Note[]; bass: Note[]; chord: string[]; drums: { beat: number; drum: 'kick' | 'snare' | 'hat' }[] }

// 王道進行。4 つのコミットで 1 周する
const CHORDS = [
  { bass: 'F2', notes: ['F3', 'A3', 'C4', 'E4'] },
  { bass: 'G2', notes: ['G3', 'B3', 'D4'] },
  { bass: 'E2', notes: ['E3', 'G3', 'B3', 'D4'] },
  { bass: 'A2', notes: ['A3', 'C4', 'E4'] },
] as const;
// どの和音に乗せても濁りにくい 5 音
const SCALE = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5', 'G5', 'A5'] as const;

export function kindOf(title: string): Kind {
  const [, head] = title.match(/^(\w+)(?:\([^)]*\))?!?:/) ?? [];
  return head === 'feat' || head === 'fix' || head === 'docs' || head === 'test' ? head : 'other';
}

/** コミット 1 つが 1 小節（4 拍）。番号の 16 進の数字が、そのまま旋律になる。 */
export function compose({ sha, title }: Commit, index: number): Measure {
  const digits = [...sha].map((digit) => Number.parseInt(digit, 16) || 0);
  const chord = CHORDS[index % CHORDS.length]!;
  const melody: Note[] = [];
  // 前の音から離れすぎないように、3 つまでしか動かない
  let at = 2 + (digits[0]! % 5);
  for (let step = 0; step < 8; step++) {
    const digit = digits[step + 1]!;
    at = Math.min(SCALE.length - 1, Math.max(0, at + (digit % 7) - 3));
    const rest = step > 0 && digits[step + 10]! < 5;
    if (!rest) melody.push({ pitch: SCALE[at]!, beat: step / 2, length: step % 2 ? 0.45 : 0.8, loud: step % 4 === 0 ? 0.9 : 0.6 });
  }
  const long = [...title].length > 30;
  return {
    kind: kindOf(title), melody, chord: [...chord.notes],
    bass: [0, 1.5, 2, 3.5].map((beat) => ({ pitch: chord.bass, beat, length: 0.5, loud: beat === 0 ? 0.9 : 0.6 })),
    drums: [
      { beat: 0, drum: 'kick' }, { beat: 2, drum: 'kick' }, { beat: 1, drum: 'snare' }, { beat: 3, drum: 'snare' },
      // 題名が長いコミットは、少し忙しい
      ...(long ? [0.5, 1.5, 2.5, 3.5] : [1.5, 3.5]).map((beat) => ({ beat, drum: 'hat' as const })),
    ],
  };
}

export function when(date: string): string {
  const time = new Date(date);
  if (Number.isNaN(time.getTime())) return '';
  const [year, month, day, hour, minute] = ['year', 'month', 'day', 'hour', 'minute'].map((type) => new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(time).find((part) => part.type === type)?.value ?? '');
  return `皇紀 ${Number(year) + 660} 年 ${month} 月 ${day} 日 ${hour}:${minute}`;
}
