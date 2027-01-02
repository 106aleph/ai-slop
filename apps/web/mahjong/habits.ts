// 自分の席の手間を省く。全自動と違って、考えない。答えを決めないときは null で、いつものように人に聞く。
import type { Call, CallOptions, Turn, TurnOptions } from './game.ts';

export interface Habits { /** 自動和了 */ win: boolean; /** ツモ切り */ toss: boolean; /** 鳴かない */ quiet: boolean }

export function turnBy({ win, toss }: Habits, options: TurnOptions, drawn: number | null): Turn | null {
  // あがれる牌は、ツモ切りでも捨てない
  if (options.tsumo) return win ? { type: 'tsumo' } : null;
  return toss && drawn !== null && options.discards.includes(drawn) ? { type: 'discard', tile: drawn } : null;
}
export function callBy({ win, quiet }: Habits, options: CallOptions): Call | null {
  if (options.ron) return win ? { type: 'ron' } : null;
  return quiet ? { type: 'pass' } : null;
}
