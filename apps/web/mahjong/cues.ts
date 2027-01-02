// どの場面で、どの効果音を、いつ鳴らすか。音そのものは effects.ts、絵は moments.ts にある。
import type { Effect } from './effects.ts';

/** 1 つの音。at は、場面が始まってからの秒。way を決めなければ、前と違うものを選ぶ */
export interface Cue { readonly name: Effect; readonly at: number; readonly gain: number; readonly way?: number; readonly pan?: number }
/** あがった瞬間。手の高さで違う。tier は、2 が満貫、6 が役満 */
export const hitOf = (tier: number): Effect => (['当たり満貫', '当たり跳満', '当たり倍満', '当たり三倍満', '当たり役満'] as const)[Math.min(4, Math.max(0, tier - 2))]!;
/** 立直。その局で、何人めか */
export const reachOf = (count: number): Effect => (['一人め', '二人め', '三人め'] as const)[Math.min(3, Math.max(1, count)) - 1]!;
/** 牌が卓に置かれるときの音。at は、動き始めてから鳴らすまでの秒で、音の山が、牌の着く時刻に来る。動きは moments.ts にある */
export const LAID = {
  // 0.3 秒と 0.4 秒に着く 2 枚に、太鼓が乗る
  ポン: { name: 'ポン', at: 0.29, gain: 0.42 },
  チー: { name: 'チー', at: 0.34, gain: 0.42 },
  カン: { name: 'カン', at: 0.2, gain: 0.55 },
  北: { name: '北抜き', at: 0.15, gain: 0.42 },
  ドラ: { name: 'ドラ', at: 0.5, gain: 0.4 },
} as const satisfies Record<string, Cue>;
