// どの場面で、どの効果音を、いつ鳴らすか。音そのものは effects.ts、絵は theatre.ts と prizes.ts にある。
import type { Effect } from './effects.ts';

/** 1 つの音。at は、場面が始まってからの秒。way を決めなければ、前と違うものを選ぶ */
export interface Cue { readonly name: Effect; readonly at: number; readonly gain: number; readonly way?: number; readonly pan?: number }
/** 卓の中の演出の流し方のうち、音に関係するところ。cue は、いちばん大きなことが起きる秒 */
export interface Beat { readonly tier: number; readonly life: number; readonly cue: number }

const WINS = ['当たり満貫', '当たり跳満', '当たり倍満', '当たり三倍満', '当たり役満'] as const;
/** あがり牌ごとの音は、焼いた音の 0.5 秒のところに、いちばん大きな動きがある */
const PEAK = 0.5;
const TILES = ['發', '白', '中', '東', '南', '西', '北', '一萬', '一筒', '一索', '赤五', '萬子', '筒子', '索子'] as const;

/** 卓の中の演出の名前から、鳴らす音。表にない名前なら、何も鳴らさない */
export function cuesOf(act: string, { tier, life, cue }: Beat): Cue[] {
  if (act === '確定') {
    const out: Cue[] = [{ name: WINS[Math.min(4, Math.max(0, tier - 2))]!, at: cue + 0.3, gain: 0.6 }];
    // 長く続くときは、合いの手を、左右から入れる
    for (let at = cue + 2.6, side = 0.5; at < life - 1; at += 1.35, side = -side) out.push({ name: '合いの手', at, gain: 0.34, pan: side });
    return out;
  }
  // ためる音は、ためおわる時刻に、終わりを合わせる
  if (act === 'ため') return [{ name: 'ため', at: Math.max(0, life - 1.5), gain: 0.4 }];
  const tile = TILES.find((one) => one === act);
  return tile ? [{ name: tile, at: Math.max(0, cue - PEAK), gain: 0.62 }] : [];
}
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
