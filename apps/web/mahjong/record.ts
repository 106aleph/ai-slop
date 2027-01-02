// 成績。このブラウザーの中にだけ残る。
import { 棚 } from '../shared/noodle.ts';
import type { Game as Table, Result } from './game.ts';

/** 1 回の対局で、自分がしたこと。点は合計で、役は、あがった回数 */
export interface Tally { hands: number; wins: number; losses: number; riichi: number; calls: number; gain: number; loss: number; yaku: Record<string, number> }
export const blank = (): Tally => ({ hands: 0, wins: 0, losses: 0, riichi: 0, calls: 0, gain: 0, loss: 0, yaku: {} });
const COUNTS = ['hands', 'wins', 'losses', 'riichi', 'calls', 'gain', 'loss'] as const;
/** ドラは役ではない。役牌は、どの牌でも 1 つに数える */
const yakuOf = (name: string): string => /ドラ$/.test(name) ? '' : /^(役牌|場風|自風) /.test(name) ? '役牌' : name;

/** 1 局の結果を足す。自分は、いつも 0 番の席 */
export function count(tally: Tally, table: Table, { winners, from, deltas }: Result): Tally {
  const win = winners.find(({ player }) => player === 0);
  const shot = from === 0 && winners.length > 0;
  const names = new Set(win?.score.yaku.map(({ name }) => yakuOf(name)).filter(Boolean));
  return {
    hands: tally.hands + 1,
    wins: tally.wins + Number(Boolean(win)),
    losses: tally.losses + Number(shot),
    riichi: tally.riichi + Number(table.players[0]!.riichi > 0),
    calls: tally.calls + Number(!table.closed(0)),
    gain: tally.gain + (win?.points ?? 0),
    loss: tally.loss - (shot ? deltas[0]! : 0),
    yaku: merge(tally.yaku, Object.fromEntries([...names].map((name) => [name, 1]))),
  };
}
const merge = (a: Record<string, number>, b: Record<string, number>) => { const all = { ...a }; for (const [name, n] of Object.entries(b)) all[name] = (Object.hasOwn(all, name) ? all[name]! : 0) + n; return all; };
const whole = (one: unknown): one is number => Number.isSafeInteger(one) && (one as number) >= 0;
/** しまってあった集計を読む。おかしければ、ないことにする */
export function readTally(one: any): Tally | undefined {
  if (!one || !COUNTS.every((key) => whole(one[key])) || !one.yaku || typeof one.yaku !== 'object' || !Object.values(one.yaku).every(whole)) return undefined;
  return { ...Object.fromEntries(COUNTS.map((key) => [key, one[key]])), yaku: { ...one.yaku } } as Tally;
}

export interface Game { place: number; score: number; winds: 1 | 2; /** 3 人で打ったとき。書いていなければ 4 人 */ seats?: 3; /** くわしい数。前に残した成績にはない */ tally?: Tally }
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
    return 手.filter((one: any) => [1, 2, 3, 4].includes(one?.place) && Number.isInteger(one.score) && [1, 2].includes(one.winds) && [undefined, 3].includes(one.seats)).map(({ tally, ...one }: any) => { const 数 = readTally(tally); return 数 ? { ...one, tally: 数 } : one; }).slice(-MOST);
  }
}

export function summary(games: readonly Game[]): string {
  return games.length ? `${games.length} 戦　平均 ${(games.reduce((sum, { place }) => sum + place, 0) / games.length).toFixed(2)} 位` : '';
}
/** 見せる数。places は順位ごとの割合。facts は名前と値で、2 つずつ対になる。役は、多い順 */
export function detail(games: readonly Game[], seats: number): { places: string[]; facts: [string, string][]; yaku: [string, number][] } {
  const part = (n: number, all: number) => all ? `${(n / all * 100).toFixed(1)}%` : '−';
  const mean = (sum: number, n: number) => n ? Math.round(sum / n).toLocaleString('ja-JP') : '−';
  const all = blank();
  for (const { tally } of games) if (tally) { for (const key of COUNTS) all[key] += tally[key]; all.yaku = merge(all.yaku, tally.yaku); }
  const { hands } = all;
  const best: [string, string] = ['最高', games.reduce((top, { score }) => Math.max(top, score), -Infinity).toLocaleString('ja-JP')];
  return {
    places: Array.from({ length: seats }, (_, i) => part(games.filter(({ place }) => place === i + 1).length, games.length)),
    facts: hands ? [
      best, ['局数', hands.toLocaleString('ja-JP')],
      ['和了率', part(all.wins, hands)], ['放銃率', part(all.losses, hands)],
      ['平均和了', mean(all.gain, all.wins)], ['平均放銃', mean(all.loss, all.losses)],
      ['立直率', part(all.riichi, hands)], ['副露率', part(all.calls, hands)],
    ] : [best],
    yaku: Object.entries(all.yaku).sort(([, a], [, b]) => b - a),
  };
}
export const load = (): Game[] => parse(棚(17, 0));
/** 3 人と 4 人は、順位の重みが違うので、分けて数える */
export const only = (games: readonly Game[], seats: number): Game[] => games.filter((one) => (one.seats ?? 4) === seats);
/** 負けたことも、忘れない。17 番の棚に入っている */
export const keep = (game: Game): Game[] => (棚(17, 1, [...load(), game].slice(-MOST)), load().length ? load() : [game]);
export const forget = (seats: number) => void 棚(17, 1, load().filter((one) => (one.seats ?? 4) !== seats));
