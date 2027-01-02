import test from 'node:test';
import assert from 'node:assert/strict';
import { robot } from './ai.ts';
import { Game, type Brain, type Happening } from './game.ts';
import { archive, archived, pack, packHand, read, readHand, turned, type Hand, type Match } from './kifu.ts';
import { pai, unpai, type Mjai } from './miai/mjai.ts';
import { study, type Advice, type Guess } from './miai/study.ts';
import { Mirror, viewOf } from './online/view.ts';
import { best, develop, project } from './reel.ts';
import { STANDARD, type Rules } from './rules.ts';
import { isRed, type Seats } from './tiles.ts';

const dice = (seed: number) => () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };
/** 答えが届く順番を、ばらばらにする。本物の Miai や友だちは、聞いた順に答えるとは限らない */
const slow = (random: () => number): Brain => ({
  turn: async (...all) => robot.turn(...all),
  call: async (...all) => { for (let i = random() * 6; i > 0; i--) await null; return robot.call(...all); },
});
async function record(seats: Seats, seed: number, rules: Rules = STANDARD): Promise<{ match: Match; seen: string[][]; scores: number[] }> {
  const random = dice(seed);
  const match: Match = { id: 'a', at: 1, seats, winds: 1, rules, spin: 0, who: Array(seats).fill('robot'), helped: true, auto: false, hands: [] };
  const seen: string[][] = [];
  const game: Game = new Game(Array.from({ length: seats }, () => slow(random)), (event) => {
    if (event.type === 'deal') seen.push([]);
    if (event.type !== 'end') seen.at(-1)!.push(JSON.stringify(event));
    if (event.type === 'result') match.hands.push({ ...game.tape!, deltas: event.result.deltas });
  }, random, 1, 0, rules);
  await game.play();
  return { match, seen, scores: game.scores };
}
const never: Brain = { turn: () => { throw new Error('聞かれた'); }, call: () => { throw new Error('聞かれた'); } };
async function replay({ seats, rules }: Match, hand: Hand): Promise<string[]> {
  const list: string[] = [];
  const game = new Game(Array(seats).fill(never), (event) => void list.push(JSON.stringify(event)), Math.random, 1, 0, rules);
  game.follow(hand);
  const result = await game.hand();
  return [...list, JSON.stringify({ type: 'result', result } satisfies Happening)];
}

test('記録は、しまって読み直しても同じで、同じ局をそのまま進められる', async () => {
  for (const seats of [4, 3] as const) for (const [seed, rules] of [[11, STANDARD], [22, STANDARD], [33, { reds: false, tanyao: false, lucky: false, bust: false }]] as const) {
    const { match, seen } = await record(seats, seed, rules);
    const back = read(JSON.parse(JSON.stringify(pack(match))))!;
    assert.deepEqual(back, match);
    for (const [i, hand] of back.hands.entries()) { assert.deepEqual(await replay(back, hand), seen[i]); assert.ok(await develop(back, hand), '牌譜でも、同じルールで進む'); }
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
  assert.deepEqual(broken((one) => { delete one.rules; })!.rules, STANDARD, 'ルールを書いていない、古い記録');
  assert.equal(broken((one) => { one.rules.threeRons = true; }), null);
  assert.equal(broken((one) => { one.who[1] = 'D'; }), null);
  for (const one of [null, 3, [], {}, 'x']) assert.equal(read(one), null);
});

test('牌譜は、どの席からでも、1 手ずつ見られる。点が合わなければ、開かない', async () => {
  for (const seats of [4, 3] as const) {
    const { match, seen } = await record(seats, 66);
    for (const [i, hand] of match.hands.entries()) {
      const { frames } = await develop(match, hand);
      assert.deepEqual(frames.map(({ event }) => event.type), seen[i]!.map((one) => JSON.parse(one).type).filter((type) => !['say', 'riichi', 'dora'].includes(type)));
      for (let seat = 0; seat < seats; seat++) {
        const mirror = new Mirror(seats);
        for (const frame of frames) {
          const event = project(mirror, frame, seat);
          assert.equal(new Set([...mirror.wall]).size, seats === 3 ? 108 : 136);
          if (event.type === 'result') assert.deepEqual(event.result.deltas, hand.deltas!.map((_, n) => hand.deltas![(n + seat) % seats]));
          // ほかの人の手も、本物の牌になる
          if (event.type === 'deal') for (const [n, { hand: held }] of mirror.players.entries()) assert.deepEqual(held, [...held].sort((a, b) => a - b), String(n));
        }
      }
    }
    await assert.rejects(develop(match, { ...match.hands[0]!, deltas: Array(seats).fill(7) }));
    await assert.rejects(develop(match, { ...match.hands[0]!, acts: match.hands[0]!.acts.slice(0, 9) }));
  }
});

test('友だちから届いた局も、自分の席から見た牌譜になる', async () => {
  const { match } = await record(4, 77);
  const hand = match.hands.at(-1)!;
  for (const you of [1, 2, 3]) {
    const mine: Match = { ...match, spin: (4 - you) % 4, hands: [turned(readHand(JSON.parse(JSON.stringify(packHand(hand))), 4), you)] };
    const [theirs, ours] = [(await develop(match, hand)).frames, (await develop(mine, mine.hands[0]!)).frames];
    const [a, b] = [new Mirror(4), new Mirror(4)];
    for (const [i, frame] of theirs.entries()) { assert.deepEqual(project(b, ours[i]!, 0), project(a, frame, you)); assert.deepEqual(viewOf(b, 0), viewOf(a, 0)); }
  }
  assert.throws(() => readHand({ ...packHand(hand), wall: [] }, 4));
});

test('牌譜は新しいものから並び、読めないものは出さずに残し、入りきらなければ古いほうを減らす', async () => {
  const { match } = await record(4, 88);
  const box = new Map<string, string>();
  let room = Infinity;
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, text: string) => { if (text.length > room) throw new Error('いっぱい'); box.set(key, text); }, removeItem: (key: string) => box.delete(key) } });
  const done = { ...match, next: { ...match.hands.at(-1)!.mark, over: true } };
  box.set('slop-19', '[{"v":99,"id":"未来"}]');
  archive({ ...done, id: '1' });
  archive({ ...done, id: '2' });
  archive({ ...done, id: '2' });
  assert.deepEqual(archived().map(({ id }) => id), ['2', '1']);
  assert.ok(box.get('slop-19')!.includes('未来'));
  // 結果の出ていない局は、残さない
  archive({ ...match, id: '3', hands: [match.hands[0]!, { ...match.hands[1]!, deltas: undefined as never }] });
  assert.equal(archived()[0]!.hands.length, 1);
  room = box.get('slop-19')!.length + 10;
  archive({ ...done, id: '4' });
  assert.equal(archived()[0]!.id, '4');
  box.set('slop-19', 'こわれた');
  assert.deepEqual(archived(), []);
  Reflect.deleteProperty(globalThis, 'localStorage');
});

test('検討は、その席に見えていたものだけを見せて、打った手と比べる', async () => {
  const { match } = await record(4, 99);
  const { frames, trail } = await develop(match, match.hands[0]!);
  const shown: Mjai[] = [];
  const notes = new Map<number, Advice>();
  // いつも、引いた牌を切ると答える
  const weigh = async (seat: number, event: Mjai): Promise<Guess[] | null> => { shown.push(event); return event.type === 'tsumo' && event.actor === seat ? [{ mjai: { type: 'dahai', pai: event.pai }, prob: 0.9 }, { mjai: { type: 'hora' }, prob: 0.06 }, { mjai: { type: 'dahai', pai: 'X' }, prob: 0.005 }] : null; };
  await study(trail, 2, weigh, (at, advice) => { if (advice) notes.set(at, advice); return true; });
  for (const event of shown) if (event.type === 'tsumo' && event.actor !== 2) assert.equal(event.pai, '?');
  for (const [seat, hand] of (shown[0]!.tehais as string[][]).entries()) assert.equal(hand.includes('?'), seat !== 2);
  assert.ok(notes.size > 4);
  for (const [at, { choices, off }] of notes) {
    const { event } = frames[at]!;
    assert.ok(event.type === 'draw' && event.player === 2);
    const mine = choices.filter((one) => one.mine);
    assert.equal(mine.length, 1);
    assert.equal(off, mine[0]!.part < 0.05);
    assert.ok(choices.every(({ tiles }) => tiles[0] !== 'X' || mine[0]!.tiles[0] === 'X'));
  }
  // 赤なしの卓では、赤い 5 の番号の牌を切っても、Miai の言うただの 5 と同じ手になる
  const plain = await record(4, 99, { ...STANDARD, reds: false });
  let fives = 0;
  for (const hand of plain.match.hands) for (const one of (await develop(plain.match, hand)).trail.asked) {
    assert.ok(!one.held.some(isRed));
    if (one.act.type === 'discard') { assert.ok(!isRed(one.act.tile)); if (pai(one.act.tile).startsWith('5')) fives++; }
  }
  assert.ok(fives);
  // やめたら、そこで止まる
  let asked = 0;
  await study(trail, 0, async () => { asked++; return null; }, () => false);
  assert.equal(asked, 1);
  for (const tile of Array.from({ length: 136 }, (_, i) => i)) assert.equal(pai(unpai(pai(tile))), pai(tile));
});

test('一覧に出すのは、自分のあがりのうち、満貫より上で、いちばん高いもの', async () => {
  let found = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { match, seen } = await record(seed % 3 ? 4 : 3, seed * 7);
    const wins = seen.flatMap((events) => { const last = JSON.parse(events.at(-1)!) as Happening; return last.type === 'result' ? last.result.winners.filter(({ player }) => !player) : []; });
    const high = wins.filter(({ score }) => score.basic > 2000).sort((a, b) => b.score.basic - a.score.basic)[0];
    const got = await best(match);
    assert.equal(got?.title, high?.score.title);
    if (high) { found++; assert.ok(wins.some(({ points }) => points === got!.points)); }
  }
  assert.ok(found);
});
