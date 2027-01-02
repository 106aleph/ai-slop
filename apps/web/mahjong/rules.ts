// 卓ごとに選べるルール。そのまま JSON にして、遠隔対戦の相手や、残した記録に渡す。
import { isRed } from './tiles.ts';

export interface Rules {
  /** 赤い 5 を入れる */
  readonly reds: boolean;
  /** 鳴いても、断幺九が付く（喰いタン） */
  readonly tanyao: boolean;
  /** 一発と裏ドラ */
  readonly lucky: boolean;
  /** 点が 0 を下回った人が出たら、そこで終わる（飛び） */
  readonly bust: boolean;
}
export const STANDARD: Rules = { reds: true, tanyao: true, lucky: true, bust: true };

/** 外から来たルールを確かめる。書いていない項目は、いつものルール。知らない項目や値があれば、正しく打てないので null */
export function readRules(from: unknown): Rules | null {
  if (from === undefined) return STANDARD;
  if (typeof from !== 'object' || from === null || Array.isArray(from)) return null;
  return Object.entries(from).every(([name, value]) => Object.hasOwn(STANDARD, name) && typeof value === 'boolean') ? { ...STANDARD, ...from } : null;
}

/**
 * Miai に任せてよいルールか。Miai のエンジンには、ルールを教える口がない。
 * 喰いタンなしでは、あがれない形に鳴いてしまうので、軽い AI が打つ
 */
export const miaiKnows = ({ tanyao }: Rules) => tanyao;

/** 牌の見た目。赤なしなら、赤い 5 も、ただの 5 に見せる */
export const faceOf = (tile: number, { reds }: Rules) => !reds && isRed(tile) ? tile + 1 : tile;
