// 遠くの人に見せる卓。見えていない牌は、山の何番目かだけを送って、何の牌かは送らない。
import { Game, type Call, type CallOptions, type Happening, type Mark, type Player, type Result, type Turn, type TurnOptions } from '../game.ts';
import { robot } from '../ai.ts';
import { STANDARD, type Rules } from '../rules.ts';
import { inUse, kindOf, type Meld } from '../tiles.ts';

/** 牌は全部、山の何番目かで書く。open が、見えている牌の中身（何番目、何の牌） */
export interface View {
  round: number; honba: number; sticks: number; spin: number; winds: 1 | 2; rules: Rules; next: number; kans: number; shown: number; current: number;
  dice: [number, number]; scores: number[]; players: Player[]; open: [number, number][]; mark: Mark | null;
}
type Swap = (n: number) => number;

const meldOf = ({ type, tiles, called, from }: Meld, tile: Swap, seat: Swap): Meld => ({ type, tiles: tiles.map(tile), ...(called === undefined ? {} : { called: tile(called) }), ...(from === undefined ? {} : { from: seat(from) }) });
const playerOf = (one: Player, tile: Swap, seat: Swap): Player => ({
  ...one, hand: one.hand.map(tile), drawn: one.drawn === null ? null : tile(one.drawn), norths: one.norths.map(tile), melds: one.melds.map((meld) => meldOf(meld, tile, seat)), river: one.river.map((thrown) => ({ ...thrown, tile: tile(thrown.tile) })),
});
const resultOf = (result: Result, tile: Swap, seat: Swap, turn: <T>(list: T[]) => T[]): Result => ({
  ...result, from: result.from === null ? null : seat(result.from), tenpai: turn(result.tenpai), deltas: turn(result.deltas),
  flows: result.flows.map(({ from, to, points }) => ({ from: seat(from), to: seat(to), points })),
  winners: result.winners.map((one) => ({ ...one, player: seat(one.player), tile: tile(one.tile), hand: one.hand.map(tile), melds: one.melds.map((meld) => meldOf(meld, tile, seat)), ...(one.liable === undefined ? {} : { liable: seat(one.liable) }) })),
});
function eventOf(event: Happening, tile: Swap, seat: Swap, turn: <T>(list: T[]) => T[]): Happening {
  switch (event.type) {
    case 'draw': case 'riichi': case 'discard': case 'north': return { ...event, player: seat(event.player), tile: tile(event.tile) };
    case 'meld': return { ...event, player: seat(event.player), meld: meldOf(event.meld, tile, seat) };
    case 'say': return { ...event, player: seat(event.player) };
    case 'result': return { ...event, result: resultOf(event.result, tile, seat, turn) };
    default: return event;
  }
}
const same = <T>(one: T) => one;
const slots = (game: Game): Swap => { const at = new Map(game.wall.map((tile, i) => [tile, i])); return (tile) => at.get(tile) ?? -1; };

/** seat の人に見える卓 */
export function viewOf(game: Game, seat: number, result: Result | null = null): View {
  const slot = slots(game);
  const seen = new Set(game.indicators);
  for (const [i, { hand, drawn, melds, river, norths }] of game.players.entries()) {
    for (const { tiles } of melds) for (const tile of tiles) seen.add(tile);
    for (const tile of [...norths, ...river.map((one) => one.tile)]) seen.add(tile);
    const won = result?.winners.some(({ player }) => player === i);
    if (i === seat || won || result?.tenpai[i]) for (const tile of drawn === null ? hand : [...hand, drawn]) seen.add(tile);
    if (won && game.players[i]!.riichi) for (const tile of game.under) seen.add(tile);
  }
  for (const { tile } of result?.winners ?? []) seen.add(tile);
  const { round, honba, sticks, spin, winds, rules, next, kans, shown, current, dice, scores } = game;
  return {
    round, honba, sticks, spin, winds, rules, next, kans, shown, current, dice, scores: [...scores],
    players: game.players.map((one, i) => {
      const out = playerOf(one, slot, same);
      // 並び順から手が読めないように、引いた順にする。見送ったことも、教えない
      return i === seat ? out : { ...out, hand: out.hand.sort((a, b) => a - b), missed: false };
    }),
    mark: game.mark,
    open: [...seen].map((tile) => [slot(tile), tile]),
  };
}
export const tellOf = (game: Game, event: Happening): Happening => eventOf(event, slots(game), same, same);

export type Ask = { kind: 'turn'; options: TurnOptions } | { kind: 'call'; options: CallOptions };
const turnOptions = (options: TurnOptions, tile: Swap): TurnOptions => ({ ...options, riichi: options.riichi.map(tile), kakan: options.kakan.map(tile), north: options.north.map(tile), discards: options.discards.map(tile) });
const pairs = (list: [number, number][], tile: Swap) => list.map(([a, b]): [number, number] => [tile(a), tile(b)]);
const callOptions = (options: CallOptions, tile: Swap, seat: Swap): CallOptions => ({ ...options, tile: tile(options.tile), from: seat(options.from), pon: pairs(options.pon, tile), chi: pairs(options.chi, tile) });
export const askOf = (game: Game, ask: Ask): Ask => ask.kind === 'turn' ? { kind: 'turn', options: turnOptions(ask.options, slots(game)) } : { kind: 'call', options: callOptions(ask.options, slots(game), same) };

const number = (one: unknown): one is number => Number.isInteger(one);
/** 遠くから届いた答え。形がおかしければ、null。ルールに合うかどうかは、卓が確かめる */
export function readTurn(game: Game, answer: unknown): Turn | null {
  const one = (answer ?? {}) as Record<string, unknown>;
  const tile = number(one.tile) ? game.wall[one.tile] ?? -1 : -1;
  if (one.type === 'tsumo' || one.type === 'nine') return { type: one.type };
  if (one.type === 'discard') return { type: 'discard', tile, riichi: one.riichi === true };
  if (one.type === 'kakan' || one.type === 'north') return { type: one.type, tile };
  if (one.type === 'ankan' && number(one.kind)) return { type: 'ankan', kind: one.kind };
  return null;
}
export function readCall(game: Game, answer: unknown): Call | null {
  const one = (answer ?? {}) as Record<string, unknown>;
  if (one.type === 'pass' || one.type === 'ron' || one.type === 'kan') return { type: one.type };
  if ((one.type === 'pon' || one.type === 'chi') && Array.isArray(one.use) && one.use.length === 2 && one.use.every(number)) return { type: one.type, use: [game.wall[one.use[0]!] ?? -1, game.wall[one.use[1]!] ?? -1] };
  return null;
}

/** 届いたものから組み立てた、手元の卓。自分は、いつも 0 番の席 */
export class Mirror extends Game {
  #me = 0;
  /** 伏せた牌の中身がわかって、仮に置いていた牌と入れ替わった */
  #swap: (a: number, b: number) => void;
  constructor(seats: number, swap: (a: number, b: number) => void = () => {}) {
    super(Array.from({ length: seats }, () => robot));
    this.#swap = swap;
    this.wall = Array.from({ length: 136 }, (_, i) => i).filter((tile) => inUse(kindOf(tile), this.seats));
  }
  #seat: Swap = (seat) => (seat - this.#me + this.scores.length) % this.scores.length;
  #turn = <T>(list: T[]): T[] => list.map((_, i) => list[(i + this.#me) % list.length]!);
  #tile: Swap = (slot) => this.wall[slot] ?? -1;

  take(view: View, me: number) {
    this.#me = me;
    for (const [slot, tile] of view.open) {
      const now = this.wall[slot]!;
      if (now === tile) continue;
      const other = this.wall.indexOf(tile);
      if (other < 0 || now === undefined) throw new Error('知らない牌');
      this.wall[slot] = tile;
      this.wall[other] = now;
      this.#swap(now, tile);
    }
    const { round, honba, sticks, winds, next, kans, shown, current, dice, scores, spin, rules = STANDARD } = view;
    this.scores = this.#turn(scores);
    this.mark = view.mark && { ...view.mark, scores: this.#turn(view.mark.scores) };
    Object.assign(this, { round, honba, sticks, winds, rules, next, kans, shown, dice, spin: this.#seat(spin), current: this.#seat(current) });
    this.players = this.#turn(view.players).map((one) => playerOf(one, this.#tile, this.#seat));
  }
  hear(event: Happening): Happening { return eventOf(event, this.#tile, this.#seat, this.#turn); }
  asked(ask: Ask): Ask { return ask.kind === 'turn' ? { kind: 'turn', options: turnOptions(ask.options, this.#tile) } : { kind: 'call', options: callOptions(ask.options, this.#tile, this.#seat) }; }
  /** 自分の答えを、山の何番目かで書き直す */
  reply(answer: Turn | Call): Turn | Call {
    const slot = slots(this);
    if ('use' in answer) return { ...answer, use: [slot(answer.use[0]), slot(answer.use[1])] };
    return 'tile' in answer ? { ...answer, tile: slot(answer.tile) } : answer;
  }
}
