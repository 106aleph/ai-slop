// 対局の記録。山と、サイコロと、聞いた順の答えだけを残す。牌の動きは、卓をもう 1 度進めれば、同じになる。
import { 棚 } from '../shared/noodle.ts';
import type { Call, Mark, Tape, Turn } from './game.ts';
import { inUse, kindOf, type Seats } from './tiles.ts';

/** 1 局。結果が出た局には、点の動きが付く */
export interface Hand extends Tape { deltas?: number[] }
/** 1 回の対局。0 番の席が自分 */
export interface Match {
  id: string;
  /** 始めた時刻（ミリ秒） */
  at: number;
  seats: Seats;
  winds: 1 | 2;
  spin: number;
  /** 席ごとの AI。0 番は自分の席 */
  who: string[];
  /** 1 度でも全自動にしたか */
  helped: boolean;
  /** 全自動のまま閉じたか */
  auto: boolean;
  hands: Hand[];
  /** 結果の出ていない局がなければ、次はここから */
  next?: Mark;
  /** 成績の集計など、ほかのところの預かりもの。中身は見ない */
  extra?: unknown;
}
/** 書き方の番号。読めない書き方に変えたら、増やす */
const VERSION = 1;
const WHO = ['A', 'B', 'C', 'robot'];

const packAct = (act: Turn | Call | null): string => {
  switch (act?.type) {
    case 'discard': return `${act.riichi ? 'r' : 'd'}${act.tile}`;
    case 'ankan': return `a${act.kind}`;
    case 'kakan': return `k${act.tile}`;
    case 'north': return `n${act.tile}`;
    case 'pon': case 'chi': return `${act.type[0]}${act.use.join()}`;
    case 'tsumo': return 't';
    case 'nine': return 'x';
    case 'ron': return 'R';
    case 'kan': return 'K';
    case 'pass': return '-';
    default: return '?';
  }
};
function readAct(text: string): Turn | Call | null {
  const plain = { t: 'tsumo', x: 'nine', R: 'ron', K: 'kan', '-': 'pass' } as const;
  if (text === '?') return null;
  if (text in plain) return { type: plain[text as keyof typeof plain] };
  const [, way, one, two] = /^([drakn])(\d+)$/.exec(text) ?? /^([pc])(\d+),(\d+)$/.exec(text) ?? [];
  const tile = Number(one);
  if (way === 'd') return { type: 'discard', tile };
  if (way === 'r') return { type: 'discard', tile, riichi: true };
  if (way === 'a') return { type: 'ankan', kind: tile };
  if (way === 'k') return { type: 'kakan', tile };
  if (way === 'n') return { type: 'north', tile };
  if (way) return { type: way === 'p' ? 'pon' : 'chi', use: [tile, Number(two)] };
  throw new Error(`知らない手: ${text}`);
}

export const pack = (match: Match) => ({ ...match, v: VERSION, hands: match.hands.map((hand) => ({ ...hand, acts: hand.acts.map(packAct).join(' ') })) });

const whole = (one: unknown): one is number => Number.isInteger(one);
const points = (one: unknown, seats: number): one is number[] => Array.isArray(one) && one.length === seats && one.every(whole);
function readMark(one: any, seats: number): Mark {
  if (!points(one?.scores, seats) || ![one.round, one.honba, one.sticks].every((n) => whole(n) && n >= 0) || typeof one.over !== 'boolean') throw new Error('局の始まりがおかしい');
  return { round: one.round, honba: one.honba, sticks: one.sticks, scores: one.scores, over: one.over };
}
function readHand(one: any, seats: Seats): Hand {
  const { wall, dice, acts, deltas } = one;
  const tiles = new Set<unknown>(wall);
  if (!Array.isArray(wall) || wall.length !== tiles.size || tiles.size !== (seats === 3 ? 108 : 136) || !wall.every((tile) => whole(tile) && tile >= 0 && tile < 136 && inUse(kindOf(tile), seats))) throw new Error('山がおかしい');
  if (!Array.isArray(dice) || dice.length !== 2 || !dice.every((n) => whole(n) && n > 0 && n < 7)) throw new Error('サイコロがおかしい');
  if (deltas !== undefined && !points(deltas, seats)) throw new Error('点の動きがおかしい');
  return { mark: readMark(one.mark, seats), wall, dice: [dice[0], dice[1]], acts: acts ? String(acts).split(' ').map(readAct) : [], ...(deltas ? { deltas } : {}) };
}
/** 形のおかしな記録と、新しすぎる書き方の記録は、null */
export function read(one: any): Match | null {
  try {
    const { v, id, at, seats, winds, spin, who, helped, auto, hands, next, extra } = one;
    if (v !== VERSION || typeof id !== 'string' || !whole(at) || ![3, 4].includes(seats) || ![1, 2].includes(winds) || !whole(spin) || spin < 0 || spin >= seats) return null;
    if (!Array.isArray(who) || who.length !== seats || !who.every((style) => WHO.includes(style)) || !Array.isArray(hands)) return null;
    return { id, at, seats, winds, spin, who, helped: helped === true, auto: auto === true, hands: hands.map((hand) => readHand(hand, seats)), ...(next ? { next: readMark(next, seats) } : {}), ...(extra === undefined ? {} : { extra }) };
  } catch { return null; }
}

/** 打ちかけの対局。18 番の棚に 1 つだけ。読めなければ、ないのと同じ */
export function paused(): Match | null {
  let match: Match | null = null;
  try { match = read(JSON.parse(棚(18, 0))); } catch { /* 壊れている */ }
  return match && (match.next || match.hands.some(({ deltas }) => !deltas)) ? match : null;
}
export const pause = (match: Match) => void 棚(18, 1, pack(match));
export const clear = () => void 棚(18, 2);
