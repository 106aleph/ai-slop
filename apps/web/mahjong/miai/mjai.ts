// 卓の出来事を、麻雀 AI の共通の書き方（MJAI）にする。返ってきた答えを、卓の言葉に戻す。
import { think, respond } from '../ai.ts';
import type { Brain, Call, CallOptions, Game, Happening, Turn, TurnOptions } from '../game.ts';
import { faceOf } from '../rules.ts';
import { isRed, kindOf } from '../tiles.ts';

export interface Mjai { type: string; [key: string]: unknown }
/** その席から見えた出来事を渡すと、打ちたい手が返る。することがなければ null */
export type Feed = (seat: number, events: Mjai[]) => Promise<Mjai | null>;

const HONORS = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];
export function pai(tile: number): string {
  const kind = kindOf(tile);
  return kind >= 27 ? HONORS[kind - 27]! : `${(kind % 9) + 1}${'mps'[Math.floor(kind / 9)]}${isRed(tile) ? 'r' : ''}`;
}

/** 名前から、その絵の牌を 1 枚 */
export function unpai(name: string): number {
  const honor = HONORS.indexOf(name);
  if (honor >= 0) return (27 + honor) * 4;
  const kind = 'mps'.indexOf(name[1]!) * 9 + Number(name[0]) - 1;
  return kind * 4 + Number(!name.endsWith('r'));
}

/** 起きたことを、seat から見た形にする。ほかの人の手は「?」 */
export function translate(game: Game, event: Happening, seat: number): Mjai[] {
  const name = (tile: number) => pai(faceOf(tile, game.rules));
  switch (event.type) {
    case 'deal': return [{
      type: 'start_kyoku', bakaze: HONORS[game.roundWind]!, kyoku: game.kyoku, honba: game.honba, kyotaku: game.sticks, oya: game.dealer, scores: [...game.scores],
      dora_marker: name(game.indicators[0]!), tehais: game.players.map(({ hand }, i) => hand.map((tile) => i === seat ? name(tile) : '?')),
    }];
    case 'draw': return [{ type: 'tsumo', actor: event.player, pai: event.player === seat ? name(event.tile) : '?' }];
    case 'say': return event.word === '立直' ? [{ type: 'reach', actor: event.player }] : [];
    case 'discard': return [{ type: 'dahai', actor: event.player, pai: name(event.tile), tsumogiri: game.players[event.player]!.river.at(-1)!.straight }];
    case 'riichi': return [{ type: 'reach_accepted', actor: event.player }];
    case 'north': return [{ type: 'kita', actor: event.player, pai: name(event.tile) }];
    case 'dora': return [{ type: 'dora', dora_marker: name(game.indicators.at(-1)!) }];
    case 'meld': {
      const { type, tiles, called, from } = event.meld;
      const actor = event.player;
      if (type === 'ankan') return [{ type, actor, consumed: tiles.map(name) }];
      // 加えた牌は、いちばん後ろにある
      if (type === 'kakan') return [{ type, actor, pai: name(tiles.at(-1)!), consumed: tiles.slice(0, -1).map(name) }];
      return [{ type: type === 'minkan' ? 'daiminkan' : type, actor, target: from, pai: name(called!), consumed: tiles.filter((tile) => tile !== called).map(name) }];
    }
    default: return [];
  }
}

/** 何かを決めてもらう出来事。来たら、前の答えは古くなる */
const FRESH = new Set(['start_kyoku', 'tsumo', 'dahai', 'chi', 'pon', 'daiminkan', 'ankan', 'kakan', 'kita']);
const same = (a: unknown, b: string[]) => Array.isArray(a) && [...a].sort().join() === [...b].sort().join();

/** 全員の席の分の出来事を、起きたそばから見せて、番が来るまでに考えておいてもらう */
export class Player implements Brain {
  #feed: Feed;
  #now: (seat: number) => boolean;
  /** 席ごとの、順番待ち。前の出来事が済んでから、次を見せる */
  #line: Promise<void>[] = [0, 1, 2, 3].map(() => Promise.resolve());
  #waiting: Mjai[][] = [[], [], [], []];
  #answer: (Mjai | null)[] = [null, null, null, null];
  /** 考えるのに失敗した回数。失敗したら、前からいる AI が代わりに打つ */
  missed = 0;
  /** now が false の席は、聞かれるまで見せない。自分で打っている席の分まで、計算しないため */
  constructor(feed: Feed, now: (seat: number) => boolean = () => true) { this.#feed = feed; this.#now = now; }

  note(game: Game, event: Happening) {
    for (const [seat, waiting] of this.#waiting.slice(0, game.seats).entries()) {
      if (event.type === 'deal') waiting.length = 0;
      waiting.push(...translate(game, event, seat));
      if (this.#now(seat)) this.#show(seat);
    }
  }
  #show(seat: number) {
    const events = this.#waiting[seat]!;
    if (!events.length) return;
    this.#waiting[seat] = [];
    this.#line[seat] = this.#line[seat]!.then(async () => {
      if (events.some(({ type }) => FRESH.has(type))) this.#answer[seat] = null;
      try { this.#answer[seat] = await this.#feed(seat, events) ?? this.#answer[seat]!; } catch (error) { this.missed++; console.warn('Miai が答えられませんでした', error); }
    });
  }
  async #ask(seat: number): Promise<Mjai | null> {
    this.#show(seat);
    await this.#line[seat];
    return this.#answer[seat]!;
  }

  turn = async (game: Game, me: number, options: TurnOptions): Promise<Turn> => {
    const want = await this.#ask(me);
    const name = (tile: number) => pai(faceOf(tile, game.rules));
    const held = game.held(me);
    const drawn = game.players[me]!.drawn;
    if (want?.type === 'hora' && options.tsumo) return { type: 'tsumo' };
    if (want?.type === 'ryukyoku' && options.nine) return { type: 'nine' };
    if (want?.type === 'ankan') { const kind = options.ankan.find((one) => same(want.consumed, held.filter((tile) => kindOf(tile) === one).map(name))); if (kind !== undefined) return { type: 'ankan', kind }; }
    if (want?.type === 'kakan') { const tile = options.kakan.find((one) => name(one) === want.pai); if (tile !== undefined) return { type: 'kakan', tile }; }
    if (want?.type === 'kita' && options.north.length) return { type: 'north', tile: options.north[0]! };
    if (want?.type === 'dahai' || want?.type === 'reach_dahai') {
      const riichi = want.type === 'reach_dahai';
      const list = (riichi ? options.riichi : options.discards).filter((tile) => name(tile) === want.pai);
      // 引いた牌を切るのか、手の中の同じ牌を切るのかも、そのとおりにする
      const tile = list.find((one) => (one === drawn) === Boolean(want.tsumogiri)) ?? list[0];
      if (tile !== undefined) return { type: 'discard', tile, riichi };
    }
    if (options.discards.length > 1) this.missed++;
    return think(game, me, options);
  };
  call = async (game: Game, me: number, options: CallOptions): Promise<Call> => {
    const want = await this.#ask(me);
    const name = (tile: number) => pai(faceOf(tile, game.rules));
    if (!want) { this.missed++; return respond(game, me, options); }
    if (want.type === 'hora' && options.ron) return { type: 'ron' };
    if (want.type === 'daiminkan' && options.kan) return { type: 'kan' };
    if (want.type === 'pon' || want.type === 'chi') { const use = options[want.type].find((pair) => same(want.consumed, pair.map(name))); if (use) return { type: want.type, use }; }
    return { type: 'pass' };
  };
}
