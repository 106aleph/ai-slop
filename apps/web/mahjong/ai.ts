// 相手の考え方。自分の手と、誰にでも見えているものだけを使う。
import type { Brain, Call, CallOptions, Game, Turn, TurnOptions } from './game.ts';
import { faceOf } from './rules.ts';
import { shanten, thirteen, waits } from './shanten.ts';
import { countKinds, doraOf, inUse, isEnd, isHonor, isRed, kindOf, numberOf, suitOf } from './tiles.ts';

/** 自分から見えている枚数。使わない牌は、もう全部見えたことにする */
export function visible(game: Game, me: number): number[] {
  const tiles = [...game.held(me), ...game.indicators];
  for (const { melds, river, norths } of game.players) tiles.push(...norths, ...melds.flatMap((meld) => meld.tiles), ...river.filter(({ called }) => !called).map(({ tile }) => tile));
  return countKinds(tiles).map((n, kind) => inUse(kind, game.seats) ? n : 4);
}

const valued = (game: Game, me: number, kind: number) => kind >= 31 || kind === 27 + game.roundWind || kind === 27 + game.windOf(me);
/** 立直している人と、3 つ以上鳴いている人を警戒する */
const threats = (game: Game, me: number) => game.players.flatMap((player, i) => i !== me && (player.riichi || player.melds.filter(({ type }) => type !== 'ankan').length >= 3) ? [i] : []);

/** その人に当たりそうな度合い。0 なら絶対に当たらない */
export function danger(game: Game, target: number, kind: number, seen: number[]): number {
  const { river, riichi } = game.players[target]!;
  const safe = new Set(river.map(({ tile }) => kindOf(tile)));
  if (riichi) {
    // 立直のあとに、ほかの人が切って通った牌も安全
    const at = river.findIndex((thrown) => thrown.riichi);
    for (const [i, other] of game.players.entries()) if (i !== target) for (const { tile } of other.river.slice(at + 1)) safe.add(kindOf(tile));
  }
  if (safe.has(kind)) return 0;
  if (isHonor(kind)) return [8, 8, 5, 2, 0][seen[kind]!]! + (valued(game, target, kind) && seen[kind]! < 3 ? 2 : 0);
  const n = numberOf(kind);
  // 両面で待たれる形が、いくつ残っているか
  let shapes = 0;
  for (const [low, out] of [[-2, -3], [1, 3]] as const) {
    const [a, b] = [n + low, n + low + 1];
    if (a < 1 || b > 9) continue;
    const other = n + out;
    if (other < 1 || other > 9) continue;
    if (safe.has(kind + out) || seen[kind + low] === 4 || seen[kind + low + 1] === 4) continue;
    shapes++;
  }
  return shapes * 6 + (isEnd(kind) ? 1.5 : 3) + (game.indicators.some((tile) => doraOf(kindOf(tile), game.seats) === kind) ? 3 : 0);
}

/** 鳴いた手で、役が付きそうか。付かないなら null。喰いタンなしなら、断幺九は頼れない。断幺九だけが頼りなら、端の牌は数えない */
function openPlan(game: Game, me: number, counts: number[], melds = game.players[me]!.melds): 'any' | 'simples' | null {
  if (melds.some(({ type, tiles }) => type !== 'chi' && valued(game, me, kindOf(tiles[0]!))) || counts.some((n, kind) => n >= 3 && valued(game, me, kind))) return 'any';
  return game.rules.tanyao && melds.every(({ tiles }) => tiles.every((tile) => !isEnd(kindOf(tile)))) ? 'simples' : null;
}
const onlySimples = (counts: number[]) => counts.map((n, kind) => isEnd(kind) ? 0 : n);

interface Choice { tile: number; steps: number; outs: number; risk: number; worth: number }

function weigh(game: Game, me: number, tiles: number[]): Choice[] {
  const { melds } = game.players[me]!;
  const held = game.held(me);
  const counts = countKinds(held);
  const seen = visible(game, me);
  const plan = game.closed(me) ? 'any' : openPlan(game, me, counts);
  const enemies = threats(game, me);
  const doras = game.indicators.map((tile) => doraOf(kindOf(tile), game.seats));
  const done = new Map<number, { steps: number; outs: number }>();
  return tiles.map((tile) => {
    const kind = kindOf(tile);
    let found = done.get(kind);
    if (!found) {
      const rest = [...counts];
      rest[kind]!--;
      const view = plan === 'simples' ? onlySimples(rest) : rest;
      const steps = shanten(view, melds.length);
      let outs = 0;
      for (let k = 0; k < 34; k++) {
        if (seen[k]! >= 4 || rest[k]! >= 4 || (plan === 'simples' && isEnd(k))) continue;
        view[k]!++;
        if (shanten(view, melds.length) < steps) outs += 4 - seen[k]!;
        view[k]!--;
      }
      done.set(kind, found = { steps, outs });
    }
    // 手放したくない度合い: ドラ、赤、役牌の対子、真ん中の牌
    const worth = (isRed(faceOf(tile, game.rules)) ? 4 : 0) + doras.filter((dora) => dora === kind).length * 5 + (valued(game, me, kind) && seen[kind]! < 3 ? 1.5 : 0) + (isHonor(kind) ? 0 : Math.min(numberOf(kind), 10 - numberOf(kind)) * 0.3);
    return { tile, ...found, risk: enemies.reduce((sum, enemy) => sum + danger(game, enemy, kind, seen), 0), worth };
  });
}

function pick(game: Game, me: number, tiles: number[]): number {
  const choices = weigh(game, me, tiles);
  const steps = Math.min(...choices.map((choice) => choice.steps));
  const enemies = threats(game, me).length;
  const outs = Math.max(...choices.filter((choice) => choice.steps === steps).map((choice) => choice.outs));
  // 立直が来ていて、まだ遠ければ降りる。1 つ手前でも、受けが狭ければ降りる
  const fold = enemies > 0 && (steps >= 2 || (steps === 1 && (outs < 12 || enemies > 1 || game.left < 16)));
  const score = ({ steps, outs, risk, worth }: Choice) => fold ? -risk * 100 - steps * 8 - worth + outs * 0.1 : -steps * 1000 + outs * 6 - worth * (steps > 1 ? 5 : 3) - risk * (steps ? 6 : 2);
  return choices.reduce((best, choice) => score(choice) > score(best) ? choice : best).tile;
}

export function think(game: Game, me: number, options: TurnOptions): Turn {
  if (options.tsumo) return { type: 'tsumo' };
  const player = game.players[me]!;
  const counts = countKinds(game.held(me));
  // 九種九牌は、国士無双まで近ければ続ける
  if (options.nine && thirteen(counts) > 3) return { type: 'nine' };
  // 北は、手の中で役に立っていなければ抜く。2 つ手前より遠ければ、対子でも抜く
  for (const tile of options.north) {
    const rest = [...counts];
    rest[kindOf(tile)]!--;
    const steps = shanten(counts, player.melds.length);
    if (player.riichi || shanten(rest, player.melds.length) <= steps || (steps >= 2 && counts[kindOf(tile)]! < 3 && thirteen(counts) > 3)) return { type: 'north', tile };
  }
  const calm = !threats(game, me).length;
  for (const kind of options.ankan) {
    const rest = [...counts];
    rest[kind] = 0;
    if (player.riichi || (calm && shanten(rest, player.melds.length + 1) <= shanten(counts, player.melds.length))) return { type: 'ankan', kind };
  }
  if (calm) for (const tile of options.kakan) {
    const rest = [...counts];
    rest[kindOf(tile)]!--;
    if (shanten(rest, player.melds.length) <= shanten(counts, player.melds.length)) return { type: 'kakan', tile };
  }
  if (options.riichi.length) {
    const seen = visible(game, me);
    const live = (tile: number) => {
      const rest = [...counts];
      rest[kindOf(tile)]!--;
      const mine = waits(rest, player.melds.length);
      const river = new Set([...player.river.map((thrown) => kindOf(thrown.tile)), kindOf(tile)]);
      const left = mine.reduce((sum, kind) => sum + 4 - seen[kind]!, 0);
      return (mine.some((kind) => river.has(kind)) ? left / 3 : left) - (isRed(faceOf(tile, game.rules)) ? 1.5 : 0);
    };
    const best = options.riichi.reduce((a, b) => live(b) > live(a) ? b : a);
    if (live(best) >= (calm ? 1 : 3)) return { type: 'discard', tile: best, riichi: true };
  }
  return { type: 'discard', tile: options.discards.length > 1 ? pick(game, me, options.discards) : options.discards[0]! };
}

export function respond(game: Game, me: number, options: CallOptions): Call {
  if (options.ron) return { type: 'ron' };
  const player = game.players[me]!;
  const counts = countKinds(player.hand);
  const melds = player.melds.length;
  if (threats(game, me).length && shanten(counts, melds) > 1) return { type: 'pass' };
  const kind = kindOf(options.tile);
  let best: Call = { type: 'pass' };
  let least = Infinity;
  const now = (() => { const plan = game.closed(me) ? 'any' : openPlan(game, me, counts); return shanten(plan === 'simples' ? onlySimples(counts) : counts, melds); })();
  for (const [type, pairs] of [['pon', options.pon], ['chi', options.chi]] as const) for (const use of pairs) {
    const rest = countKinds(player.hand.filter((tile) => !use.includes(tile)));
    const after = [...player.melds, { type, tiles: [...use, options.tile] }];
    const plan = openPlan(game, me, rest, after);
    if (!plan) continue;
    const view = plan === 'simples' ? onlySimples(rest) : rest;
    const steps = shanten(view, melds + 1);
    const value = type === 'pon' && valued(game, me, kind);
    // 役牌は早めに鳴く。ほかは、2 つ手前からで、近づくときだけ
    if (steps < now && steps < least && (value || steps <= (game.left < 30 ? 1 : 0) + (melds ? 1 : 0))) { best = { type, use }; least = steps; }
  }
  return best;
}

export const robot: Brain = { turn: think, call: respond };
