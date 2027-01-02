// 牌譜の検討。その席に見えていた出来事だけを Miai に見せて、打った手と比べる。
import type { Call, CallOptions, Happening, Turn, TurnOptions } from '../game.ts';
import { faceOf, type Rules } from '../rules.ts';
import { kindOf } from '../tiles.ts';
import { pai, translate, type Mjai } from './mjai.ts';
import type { Game } from '../game.ts';

/** Miai の考えた手と、選ぶ割合 */
export interface Guess { mjai: Mjai; prob: number }
/** 1 つの手の、名前と牌と割合。mine は、本当に打った手 */
export interface Choice { word: string; tiles: string[]; part: number; mine: boolean }
export interface Advice { choices: Choice[]; /** Miai なら、まず選ばない手を打った */ off: boolean }
/** 打った人に聞いたことと、その答え */
export interface Asked { seat: number; at: number; act: Turn | Call; /** 選びようがなかった */ forced: boolean; held: number[] }
/** 席ごとの、見えていた出来事。at は、牌譜の何手目か */
export interface Trail { seen: { at: number; event: Mjai }[][]; asked: Asked[] }

/** これより選ばれにくい手を打っていたら、印を付ける */
const RARE = 0.05;
const WORDS: Record<string, string> = { hora: 'あがり', ryukyoku: '九種九牌', reach_dahai: '立直', ankan: 'カン', kakan: 'カン', daiminkan: 'カン', kita: '北抜き', pon: 'ポン', chi: 'チー', none: '見送る', dahai: '' };
const list = (one: unknown): string[] => Array.isArray(one) ? one.map(String).sort() : [];
const tilesOf = ({ type, pai: tile, consumed }: Mjai): string[] => ['dahai', 'reach_dahai', 'kakan'].includes(type) ? [String(tile)] : ['pon', 'chi'].includes(type) ? list(consumed) : type === 'ankan' ? list(consumed).slice(0, 1) : [];
/** 手出しかツモ切りかは、分けない */
const keyOf = (mjai: Mjai) => `${mjai.type} ${tilesOf(mjai).join()}`;

/** 打った手を、Miai の書き方にする */
function spell({ act, held }: Asked): Mjai {
  switch (act.type) {
    case 'discard': return { type: act.riichi ? 'reach_dahai' : 'dahai', pai: pai(act.tile) };
    case 'tsumo': case 'ron': return { type: 'hora' };
    case 'nine': return { type: 'ryukyoku' };
    case 'ankan': return { type: 'ankan', consumed: held.filter((tile) => kindOf(tile) === act.kind).map(pai) };
    case 'kakan': return { type: 'kakan', pai: pai(act.tile) };
    case 'north': return { type: 'kita' };
    case 'kan': return { type: 'daiminkan' };
    case 'pon': case 'chi': return { type: act.type, consumed: act.use.map(pai) };
    default: return { type: 'none' };
  }
}

/** 赤なしの卓では、打った牌も、Miai に見せたときと同じ、ただの 5 にそろえる */
function plain(act: Turn | Call, rules: Rules): Turn | Call {
  const face = (tile: number) => faceOf(tile, rules);
  if ('tile' in act) return { ...act, tile: face(act.tile) };
  return 'use' in act ? { ...act, use: act.use.map(face) } as Call : act;
}

export class Recorder {
  readonly trail: Trail;
  constructor(seats: number) { this.trail = { seen: Array.from({ length: seats }, () => []), asked: [] }; }
  note(game: Game, event: Happening, at: number) { for (const [seat, seen] of this.trail.seen.entries()) for (const one of translate(game, event, seat)) seen.push({ at, event: one }); }
  hear(game: Game, seat: number, options: TurnOptions | CallOptions, act: Turn | Call, at: number) {
    const forced = 'discards' in options && options.discards.length === 1 && !options.tsumo && !options.riichi.length && !options.ankan.length && !options.kakan.length && !options.north.length && !options.nine;
    const { asked } = this.trail;
    act = plain(act, game.rules);
    const old = asked.findIndex((one) => one.seat === seat && one.at === at);
    // ロンを見送ると、鳴くかどうかを、もう 1 度聞かれる。見送らなかったほうが、本当の答え
    if (old >= 0) { if (act.type !== 'pass') asked[old]!.act = act; return; }
    asked.push({ seat, at, act, forced, held: game.held(seat).map((tile) => faceOf(tile, game.rules)) });
  }
}

/** 考えた手を、多い順に 3 つまで。打った手がその中になければ、後ろに足す */
export function compare(asked: Asked, guesses: readonly Guess[]): Advice {
  const mine = spell(asked);
  const all = new Map<string, Choice>();
  for (const { mjai, prob } of guesses) {
    const key = keyOf(mjai);
    const one = all.get(key);
    if (one) one.part += prob; else all.set(key, { word: WORDS[mjai.type] ?? mjai.type, tiles: tilesOf(mjai), part: prob, mine: key === keyOf(mine) });
  }
  if (!all.has(keyOf(mine))) all.set(keyOf(mine), { word: WORDS[mine.type]!, tiles: tilesOf(mine), part: 0, mine: true });
  const sorted = [...all.values()].sort((a, b) => b.part - a.part);
  const choices = sorted.filter((one, i) => one.mine || (i < 3 && one.part >= 0.01));
  return { choices, off: !sorted[0]!.mine && sorted.find((one) => one.mine)!.part < RARE };
}

/** 1 局を、seat の席から順に考えさせる。1 手わかるたびに tell を呼び、false が返ったら、そこでやめる */
export async function study(trail: Trail, seat: number, weigh: (seat: number, event: Mjai) => Promise<Guess[] | null>, tell: (at: number, advice: Advice | null, part: number) => boolean) {
  const asked = new Map(trail.asked.filter((one) => one.seat === seat && !one.forced).map((one) => [one.at, one]));
  const seen = trail.seen[seat]!;
  const last = Math.max(-1, ...asked.keys());
  const done = new Set<number>();
  for (const [i, { at, event }] of seen.entries()) {
    if (at > last) break;
    const guesses = await weigh(seat, event);
    const one = asked.get(at);
    // 立直と言ったあとにも、何を切るかを考える。見たいのは、その手の最初の考えだけ
    const fresh = one && guesses?.length && !done.has(at);
    if (fresh) done.add(at);
    if (!tell(at, fresh ? compare(one, guesses) : null, (i + 1) / seen.length)) return;
  }
  tell(-1, null, 1);
}
