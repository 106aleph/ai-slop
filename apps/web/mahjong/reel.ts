// 牌譜。記録のとおりに卓をもう 1 度進めて、1 手ずつの卓を並べる。
import { Game, type Brain, type Happening, type Result } from './game.ts';
import type { Hand, Match } from './kifu.ts';
import { Recorder, type Trail } from './miai/study.ts';
import { Mirror, tellOf, viewOf, type View } from './online/view.ts';

/** 1 手。牌は、どれも山の何番目かで書いてあり、全部の中身が open に入っている */
export interface Frame { event: Happening; view: View }

const broken = () => { throw new Error('記録が途中で切れている'); };
const nobody: Brain = { turn: broken, call: broken };
/** 卓の見た目が変わるところだけを、1 手に数える */
const STEPS = new Set(['deal', 'draw', 'discard', 'north', 'meld']);

/** 今の進め方で打ち直して、点の動きが記録と違えば、開かない */
export async function develop(match: Match, hand: Hand): Promise<{ frames: Frame[]; trail: Trail; result: Result }> {
  const frames: Frame[] = [];
  const recorder = new Recorder(match.seats);
  let open: [number, number][] = [];
  const keep = (event: Happening) => {
    if (event.type === 'deal') open = game.wall.map((tile, slot) => [slot, tile]);
    frames.push({ event: tellOf(game, event), view: { ...viewOf(game, 0, event.type === 'result' ? event.result : null), open } });
  };
  const game: Game = new Game(Array.from({ length: match.seats }, () => nobody), (event) => { if (STEPS.has(event.type)) keep(event); recorder.note(game, event, frames.length - 1); }, () => 0, match.winds, match.spin, match.rules);
  game.onFollow = (player, options, answer) => recorder.hear(game, player, options, answer, frames.length - 1);
  game.follow(hand);
  const result = await game.hand();
  if (String(result.deltas) !== String(hand.deltas)) throw new Error('記録と結果が違う');
  keep({ type: 'result', result });
  return { frames, trail: recorder.trail, result };
}

/** 1 手を、seat の人の側から見た卓にする。手牌は、並べ直す */
export function project(mirror: Mirror, { event, view }: Frame, seat: number): Happening {
  mirror.take(view, seat);
  for (const { hand } of mirror.players) hand.sort((a, b) => a - b);
  return mirror.hear(event);
}
