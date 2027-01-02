import test from 'node:test';
import assert from 'node:assert/strict';
import { robot } from './ai.ts';
import { Game, type Brain, type Happening } from './game.ts';
import { pack, read, type Hand, type Match } from './kifu.ts';
import type { Seats } from './tiles.ts';

const dice = (seed: number) => () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };
/** 答えが届く順番を、ばらばらにする。本物の Miai や友だちは、聞いた順に答えるとは限らない */
const slow = (random: () => number): Brain => ({
  turn: async (...all) => robot.turn(...all),
  call: async (...all) => { for (let i = random() * 6; i > 0; i--) await null; return robot.call(...all); },
});
async function record(seats: Seats, seed: number): Promise<{ match: Match; seen: string[][]; scores: number[] }> {
  const random = dice(seed);
  const match: Match = { id: 'a', at: 1, seats, winds: 1, spin: 0, who: Array(seats).fill('robot'), helped: true, auto: false, hands: [] };
  const seen: string[][] = [];
  const game: Game = new Game(Array.from({ length: seats }, () => slow(random)), (event) => {
    if (event.type === 'deal') seen.push([]);
    if (event.type !== 'end') seen.at(-1)!.push(JSON.stringify(event));
    if (event.type === 'result') match.hands.push({ ...game.tape!, deltas: event.result.deltas });
  }, random);
  await game.play();
  return { match, seen, scores: game.scores };
}
const never: Brain = { turn: () => { throw new Error('聞かれた'); }, call: () => { throw new Error('聞かれた'); } };
async function replay(seats: Seats, hand: Hand): Promise<string[]> {
  const list: string[] = [];
  const game = new Game(Array(seats).fill(never), (event) => void list.push(JSON.stringify(event)));
  game.follow(hand);
  const result = await game.hand();
  return [...list, JSON.stringify({ type: 'result', result } satisfies Happening)];
}

test('記録は、しまって読み直しても同じで、同じ局をそのまま進められる', async () => {
  for (const seats of [4, 3] as const) for (const seed of [11, 22, 33]) {
    const { match, seen } = await record(seats, seed);
    const back = read(JSON.parse(JSON.stringify(pack(match))))!;
    assert.deepEqual(back, match);
    for (const [i, hand] of back.hands.entries()) assert.deepEqual(await replay(seats, hand), seen[i]);
  }
});

test('局のどこで閉じても、続きを打てば、同じ結果になる', async () => {
  const { match, seen } = await record(4, 44);
  const [hand] = match.hands as [Hand];
  for (let cut = 0; cut <= hand.acts.length; cut += 7) {
    // 聞いた人のうち、まだ答えていない人がいる
    const acts = hand.acts.map((act, i) => i >= cut ? null : act).slice(0, cut + 2);
    const late: string[] = [];
    let asked = 0;
    const brain: Brain = { turn: (...all) => { asked++; return robot.turn(...all); }, call: (...all) => { asked++; return robot.call(...all); } };
    const game: Game = new Game([brain, brain, brain, brain], (event) => { if (!game.following) late.push(JSON.stringify(event)); });
    game.follow({ ...hand, acts });
    await game.hand();
    assert.equal(asked, hand.acts.length - cut);
    assert.deepEqual(late, seen[0]!.slice(0, -1).slice(-late.length));
    assert.deepEqual(game.tape!.acts, hand.acts);
  }
});

test('おかしな記録と、知らない書き方の記録は、開かない', async () => {
  const { match } = await record(4, 55);
  const good = JSON.stringify(pack(match));
  const broken = (change: (one: any) => void) => { const one = JSON.parse(good); change(one); return read(one); };
  assert.ok(broken(() => {}));
  assert.equal(broken((one) => { one.v = 2; }), null);
  assert.equal(broken((one) => { one.hands[0].wall[0] = one.hands[0].wall[1]; }), null);
  assert.equal(broken((one) => { one.hands[0].wall.pop(); }), null);
  assert.equal(broken((one) => { one.hands[0].acts = 'd1 z9'; }), null);
  assert.equal(broken((one) => { one.hands[0].mark.scores = [1]; }), null);
  assert.equal(broken((one) => { one.who[1] = 'D'; }), null);
  for (const one of [null, 3, [], {}, 'x']) assert.equal(read(one), null);
});
