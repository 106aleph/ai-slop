// あがり牌から、どの演出を見せるかを決める。演出そのものは、卓の中で動く（prizes.ts と theatre.ts）。
import { isRed, kindOf } from './tiles.ts';

export type PrizeName = '東' | '南' | '西' | '北' | '白' | '發' | '中' | '一萬' | '一筒' | '一索' | '赤五' | '萬子' | '筒子' | '索子';
/** あがり牌の演出。字牌と、一萬、一筒、一索、赤い五は 1 枚ずつ違う。ほかは、牌の数だけ、のぼり、輪、竹が出る。絵ではなく、卓の中で動く（prizes.ts と theatre.ts） */
export const prizeOf = (tile: number): { scene: PrizeName; n: number } => {
  const kind = kindOf(tile);
  if (kind > 26) return { scene: (['東', '南', '西', '北', '白', '發', '中'] as const)[kind - 27]!, n: 1 };
  const [suit, n] = [Math.floor(kind / 9), (kind % 9) + 1];
  if (isRed(tile)) return { scene: '赤五', n };
  return { scene: (n > 1 ? ['萬子', '筒子', '索子'] as const : ['一萬', '一筒', '一索'] as const)[suit]!, n };
};
