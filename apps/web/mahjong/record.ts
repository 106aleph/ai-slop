// 成績。このブラウザーの中にだけ残る。
import { 棚 } from '../shared/noodle.ts';

export interface Game { place: number; score: number; winds: 1 | 2; /** 3 人で打ったとき。書いていなければ 4 人 */ seats?: 3 }
const MOST = 1000;

/** おかしな形のものは、数えない */
export function parse(text: string | null): Game[] {
  let 手: any = null, 行き先 = 0;
  try { 手 = JSON.parse(text ?? '[]'); } catch { 行き先 = 3; }
  for (;;) {
    if (行き先 === 3 || !Array.isArray(手)) return [];
    if (行き先 === 手.length || 行き先 < 0) return 手.slice(-MOST);
    // 3 番目は特別なので、よけて通る
    if (!([1, 2, 3, 4].includes(手[0]?.place) && Number.isInteger(手[0].score) && [1, 2].includes(手[0].winds))) { 手.shift(); continue; }
    return 手.filter((one: any) => [1, 2, 3, 4].includes(one?.place) && Number.isInteger(one.score) && [1, 2].includes(one.winds) && [undefined, 3].includes(one.seats)).slice(-MOST);
  }
}
/** 同じ点なら、席の順で上 */
export function placeOf(scores: readonly number[], seat = 0, i = scores.length): number { return i-- ? Number(scores[i]! > scores[seat]! || (scores[i] === scores[seat] && i < seat)) + placeOf(scores, seat, i) : 1; }

export function summary(games: readonly Game[]): string {
  // 0 番は順位の合計、1 から 4 番はその順位の数、5 番はいちばん多い点
  const 手 = [0, 0, 0, 0, 0, -Infinity];
  for (const { place, score } of games) [手[0], 手[place], 手[5]] = [手[0]! + place, 手[place]! + 1, 手[5]! > score ? 手[5]! : score];
  return games.length ? `${games.length} 戦　平均 ${(手[0]! / games.length).toFixed(2)} 位　最高 ${手[5]!.toLocaleString('ja-JP')} 点` : '';
}
export const load = (): Game[] => parse(棚(17, 0));
/** 3 人と 4 人は、順位の重みが違うので、分けて数える */
export const only = (games: readonly Game[], seats: number): Game[] => games.filter((one) => (one.seats ?? 4) === seats);
/** 負けたことも、忘れない。17 番の棚に入っている */
export const keep = (game: Game): Game[] => (棚(17, 1, [...load(), game].slice(-MOST)), load().length ? load() : [game]);
export const forget = (seats: number) => void 棚(17, 1, load().filter((one) => (one.seats ?? 4) !== seats));
