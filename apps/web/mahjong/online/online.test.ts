import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { robot } from '../ai.ts';
import { Game, type Call, type Happening, type Turn } from '../game.ts';
import { readHand, turned } from '../kifu.ts';
import { develop } from '../reel.ts';
import { kindOf } from '../tiles.ts';
import { Cutter, hello, post, read, type Connect } from './mqtt.ts';
import { Room, nameFor, type Item, type News } from './room.ts';
import { anyWord, between, open, seal, tidy, whoami } from './secret.ts';
import { STANDARD } from '../rules.ts';
import { Mirror, readCall, readTurn, tellOf, viewOf } from './view.ts';

test('中継の言葉を、切れ目がずれても読める', () => {
  const one = post('a/b', new Uint8Array(300).fill(7));
  const all = new Uint8Array([...one, ...hello('x'), ...one]);
  const cutter = new Cutter();
  const found = Array.from({ length: Math.ceil(all.length / 11) }, (_, i) => cutter.add(all.slice(i * 11, i * 11 + 11))).flat();
  assert.deepEqual(found.map(({ kind }) => kind), [3, 1, 3]);
  assert.equal(read(found[2]!.body).topic, 'a/b');
  assert.equal(read(found[2]!.body).data.length, 300);
  assert.throws(() => new Cutter().add(Uint8Array.of(0x30, 255, 255, 255, 127)));
});

test('合言葉は、口で伝えても同じになる', () => {
  assert.equal(tidy(' ネギ・たぬき　４８２ '), 'ねぎたぬき482');
  const words = Array.from({ length: 300 }, anyWord);
  assert.ok(new Set(words).size > 295);
  for (const word of words) assert.match(word, /^[ぁ-ん]{4,10}\d{3}$/);
  assert.equal(nameFor('　\u202eあいうえおかきくけこ\n'), 'あいうえおかきく');
});

test('2 人だけの鍵は、ほかの人には開かない', async () => {
  const [a, b, c] = await Promise.all([whoami(null), whoami(null), whoami(null)]);
  const box = await seal(await between(a!, b!.pub), 't', { ok: 1 });
  assert.deepEqual(await open(await between(b!, a!.pub), 't', box), { ok: 1 });
  assert.equal(await open(await between(c!, a!.pub), 't', box), null);
  assert.equal(await open(await between(b!, a!.pub), 'u', box), null, '別の場所へ流し直しても、開かない');
});

const wire = <T>(one: T) => JSON.parse(JSON.stringify(one)) as T;
let seed = 7;
const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };

test('遠くの卓は、元の卓と同じに見えて、見えない牌は送らない', async () => {
  for (const [seats, me] of [[4, 1], [4, 2], [4, 3], [3, 1], [3, 2]] as const) {
    const mirror = new Mirror(seats);
    const rules = { ...STANDARD, reds: me !== 1, bust: false };
    const turn = <T>(list: T[]) => list.map((_, i) => list[(i + me) % seats]!);
    const game: Game = new Game(Array.from({ length: seats }, () => robot), (event) => {
      const result = event.type === 'result' ? event.result : null;
      const view = wire(viewOf(game, me, result));
      mirror.take(view, me);
      const shown = new Set(view.open.map(([, tile]) => tile));
      assert.equal(new Set(mirror.wall).size, game.size);
      assert.deepEqual(mirror.scores, turn(game.scores));
      assert.deepEqual(mirror.rules, rules);
      assert.deepEqual(mirror.held(0), game.held(me));
      assert.deepEqual(mirror.indicators, game.indicators);
      assert.equal(mirror.dealer, (game.dealer - me + seats) % seats);
      assert.equal(mirror.left, game.left);
      assert.deepEqual(mirror.players.map(({ norths }) => norths), turn(game.players).map(({ norths }) => norths));
      assert.deepEqual(mirror.players.map(({ river }) => river), turn(game.players).map(({ river }) => river));
      assert.deepEqual(mirror.players.map(({ melds }) => melds.map(({ tiles }) => tiles)), turn(game.players).map(({ melds }) => melds.map(({ tiles }) => tiles)));
      for (const [i, one] of game.players.entries()) if (i !== me && !result) for (const tile of game.held(i)) assert.ok(!shown.has(tile), '手牌');
      if (!result) for (const tile of game.wall.slice(game.next, game.size - 14)) assert.ok(!shown.has(tile), '山');
      const heard = mirror.hear(wire(tellOf(game, event)));
      if (event.type === 'discard') assert.equal((heard as { tile: number }).tile, event.tile);
      if (heard.type === 'result' && result) {
        assert.deepEqual(heard.result.winners.map(({ hand, tile }) => [...hand, tile]), result.winners.map(({ hand, tile }) => [...hand, tile]));
        assert.deepEqual(heard.result.deltas, turn(result.deltas));
        if (result.winners.some(({ player }) => game.players[player]!.riichi)) assert.deepEqual(mirror.under, game.under);
      }
    }, random, 1, 2, rules);
    await game.play();
    assert.equal(mirror.ranking().map((seat) => (seat + me) % seats).join(), game.ranking().join());
  }
});

test('形のおかしい答えは、読まない', () => {
  const game = new Game([robot, robot, robot, robot]);
  for (const bad of [null, 1, 'ron', {}, { type: 'ankan' }, { type: 'chi', use: [1] }, { type: 'pon', use: ['a', 'b'] }]) { assert.equal(readTurn(game, bad), null); assert.equal(readCall(game, bad), null); }
});

/** 作り物の中継。lose が true を返したものは、届かない */
function relay(lose: () => boolean): { connect: Connect } {
  const all = new Set<{ topics: readonly string[]; hear(topic: string, data: Uint8Array): void }>();
  return { connect: (topics, hear) => {
    const me = { topics, hear };
    all.add(me);
    return { up: true, close: () => { all.delete(me); }, send: (topic, data) => { for (const one of all) if (one.topics.some((want) => want === topic || (want.endsWith('/+') && topic.startsWith(want.slice(0, -1)))) && !lose()) setTimeout(() => one.hear(topic, data), Math.random() * 3); } };
  } };
}
const SECOND = 12;
const until = async (ok: () => unknown, what: string) => { for (let i = 0; i < 2000; i++) { if (ok()) return; await new Promise((done) => setTimeout(done, 5)); } assert.fail(what); };

/** 2 人分の番号。卓が 2 つできても、先の人が持つ */
const pair = async () => (await Promise.all([whoami(null), whoami(null)])).sort((a, b) => a.pub < b.pub ? -1 : 1).map((me) => Promise.resolve(me));
const rooms: Room[] = [];
// どのテストも、いつも同じ山から始める。最初の局で誰かが役満に放銃して終わると、2 局目を待つテストが進まない
beforeEach(() => { seed = 7; });
// 途中で失敗しても、時計を残さない。残すと、失敗が出ずに止まって見える
afterEach(() => { for (const room of rooms.splice(0)) room.leave(); });
/** 遠くの人。届いたものから卓を組み立てて、軽い AI と同じ手を返す */
async function friend(word: string, name: string, connect: Connect, me = whoami(null), seats: 3 | 4 = 4, second = SECOND) {
  const news: News[] = [];
  const mirror = new Mirror(seats);
  const events: Happening['type'][] = [];
  const state = { you: 0, asks: 0, quiet: false };
  const hear = (item: Item) => {
    if (item.kind === 'members') state.you = item.you;
    if (item.kind === 'sync') mirror.take(item.view, state.you);
    if (item.kind === 'event') { mirror.take(item.view, state.you); events.push(item.event.type); }
    if (item.kind === 'ask' && !state.quiet) {
      state.asks++;
      const ask = mirror.asked(item.ask);
      const answer = ask.kind === 'turn' ? robot.turn(mirror, 0, ask.options) : robot.call(mirror, 0, ask.options);
      room.reply(item.q, mirror.reply(answer as Turn | Call));
    }
  };
  const room: Room = await Room.enter(word, name, await me, seats, (one) => { news.push(one); if (one.type === 'item') hear(one.item); }, connect, second);
  rooms.push(room);
  return { name, room, news, mirror, events, state, has: (type: News['type']) => news.some((one) => one.type === type) };
}

test('同じ合言葉で集まって、落としながらでも、最後まで打てる', async () => {
  const { connect } = relay(() => Math.random() < 0.1);
  const [stranger, ...trio] = await Promise.all([friend('ちくわ', '他人', connect), friend('ねぎたぬき', '主', connect), friend('ネギ タヌキ', 'あ', connect), friend('ねぎたぬき', 'い', connect)]);
  // 声が落ちるので、誰が卓を持つかは、決まっていない
  await until(() => trio.filter(({ room }) => room.role === 'guest').length === 2 && trio.some(({ room }) => room.role === 'host' && room.names.filter(Boolean).length === 3), '席につく');
  const host = trio.find(({ room }) => room.role === 'host')!;
  const [a, b] = trio.filter((one) => one !== host) as [typeof host, typeof host];
  await until(() => stranger.has('host'), '違う合言葉なら、別の部屋');
  assert.deepEqual([...host.room.names].sort(), ['あ', 'い', null, '主'].sort());
  host.room.start();
  const all = [1, 2, 3].map(() => host.room.brain(robot));
  const game: Game = new Game([robot, ...all], (event) => host.room.tell(game, event), random, 1, 3);
  await game.play();
  // 遅いマシンでは、いなくなったことにされることもある。そのあいだの出来事は、届かなくてよい
  const whole = !host.news.some((one) => one.type === 'members' && one.gone.some(Boolean));
  for (const one of [a, b]) {
    await until(() => one.events.at(-1) === 'end', '最後まで届く');
    assert.ok(one.state.asks > 5);
    assert.deepEqual(one.mirror.scores, game.scores.map((_, i) => game.scores[(i + one.state.you) % 4]!));
    if (whole) assert.equal(one.events.filter((type) => type === 'deal').length, one.events.filter((type) => type === 'result').length);
  }
  host.room.leave();
  await until(() => a.room.role === 'host' || b.room.role === 'host', '卓を持つ人が帰っても、部屋は続く');
  for (const one of [a, b, stranger]) one.room.leave();
});

test('途中でいなくなったら AI が打ち、戻ってきたら同じ席に座る', async () => {
  const { connect } = relay(() => false);
  const [owner, second] = await pair();
  const host = await friend('こたつみかん', '主', connect, owner);
  await until(() => host.has('host'), '卓を出す');
  const first = await friend('こたつみかん', 'あ', connect, second);
  await until(() => first.has('guest'), '席につく');
  first.state.quiet = true;
  host.room.start();
  let hands = 0;
  const game: Game = new Game([robot, host.room.brain(robot), robot, robot], async (event) => { host.room.tell(game, event); if (event.type === 'deal') hands++; if (event.type === 'draw') await new Promise((done) => setTimeout(done, 1)); }, random, 2);
  const over = game.play();
  await new Promise((done) => setTimeout(done, 100));
  first.room.leave();
  await until(() => hands > 1, 'AI が代わりに打って、次の局へ進む');
  const again = await friend('こたつみかん', 'あ', connect, second);
  await until(() => again.state.asks > 0, '戻ってきて、また打つ');
  assert.equal(again.state.you, 1);
  await over;
  await until(() => again.events.at(-1) === 'end', '最後まで届く');
  assert.deepEqual(again.mirror.players[0]!.hand.map(kindOf), game.players[1]!.hand.map(kindOf));
  host.room.leave();
  again.room.leave();
});

test('同時に来ても、卓は 1 つ。4 人の次は、入れない', async () => {
  const { connect } = relay(() => false);
  const all = await Promise.all(['1', '2', '3', '4'].map((name) => friend('やかんいるか', name, connect)));
  await until(() => all.filter(({ room }) => room.role === 'host').length === 1 && all.filter(({ room }) => room.role === 'guest').length === 3, '1 人が持って、3 人がつく');
  await until(() => all.some(({ room }) => room.role === 'host' && room.names.every(Boolean)), '席が埋まる');
  const fifth = await friend('やかんいるか', '5', connect);
  await until(() => fifth.has('full'), '断られる');
  for (const { room } of all) room.leave();
});

test('席は対局のたびに引き直して、全員に同じ並びが伝わる。対局中は動かない', async () => {
  const { connect } = relay(() => false);
  const [owner, second] = await pair();
  const host = await friend('おでんかもめ', '主', connect, owner);
  await until(() => host.has('host'), '卓を出す');
  const guests = [await friend('おでんかもめ', 'あ', connect, second), await friend('おでんかもめ', 'い', connect)];
  await until(() => host.room.names.filter(Boolean).length === 3, '席につく');
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) { host.room.draw(random); seen.add(host.room.names.map((name) => name ?? '-').join('')); }
  assert.deepEqual([...seen].sort(), ['主あい-', '主あ-い', '主いあ-', '主い-あ', '主-あい', '主-いあ'].sort(), 'どの並びにもなる');
  const settled = () => guests.every(({ name, state }) => host.room.names[state.you] === name);
  await until(settled, '自分の席が伝わる');
  host.room.start();
  const before = host.room.names;
  for (let i = 0; i < 20; i++) host.room.draw(random);
  assert.deepEqual(host.room.names, before);
});

test('3 人でも、北を抜いて、最後まで打てる', async () => {
  const { connect } = relay(() => false);
  const [first, second] = await pair();
  const host = await friend('ふとんくじら', '主', connect, first, 3);
  host.room.agree({ ...STANDARD, reds: false, bust: false }, false);
  await until(() => host.has('host'), '卓を出す');
  const guest = await friend('ふとんくじら', 'あ', connect, second, 3);
  await until(() => guest.has('guest'), '席につく');
  assert.equal(host.room.names.length, 3);
  // 手紙は順番どおりに着くとは限らない。席についたのが先に分かることもある
  await until(() => !guest.room.rules.bust, '卓のルールが届く');
  assert.deepEqual(guest.room.rules, host.room.rules, '卓を引き継いでも同じルールで打てるように、席についたら分かる');
  host.room.start();
  const game: Game = new Game([robot, host.room.brain(robot), robot], (event) => host.room.tell(game, event), random, 1, 1, host.room.rules);
  await game.play();
  await until(() => guest.events.at(-1) === 'end', '最後まで届く');
  // 終わった局の記録も届いて、自分の席から見返せる
  const ends = guest.news.flatMap((one) => one.type === 'item' && one.item.kind === 'event' && one.item.event.type === 'result' ? [one.item] : []);
  assert.ok(ends.length > 2);
  for (const { hand, event } of ends) {
    const mine = turned(readHand(hand, 3), 1);
    const deltas = event.type === 'result' ? event.result.deltas : [];
    assert.deepEqual(mine.deltas, [1, 2, 0].map((seat) => deltas[seat]));
    assert.equal((await develop({ id: '', at: 0, seats: 3, winds: 1, rules: host.room.rules, spin: 0, who: [], helped: false, auto: false, hands: [] }, mine)).frames.at(-1)!.event.type, 'result');
  }
  assert.ok(guest.events.includes('north'));
  assert.deepEqual(guest.mirror.rules, host.room.rules);
  assert.deepEqual(guest.mirror.scores, [1, 2, 0].map((seat) => game.scores[seat]!));
  host.room.leave();
  guest.room.leave();
});

test('切れているあいだに終わっても、終局が届き、次の対局の席にもつける', async () => {
  const { connect } = relay(() => false);
  let cut = false;
  const weak: Connect = (topics, hear) => { const net = connect(topics, (topic, data) => { if (!cut) hear(topic, data); }); return { get up() { return !cut; }, close: net.close, send: (topic, data) => { if (!cut) net.send(topic, data); } }; };
  const [first, second] = await pair();
  const host = await friend('みかんやかん', '主', connect, first);
  await until(() => host.has('host'), '卓を出す');
  const guest = await friend('みかんやかん', 'あ', weak, second);
  await until(() => guest.has('guest'), '席につく');
  host.room.start();
  const game: Game = new Game([robot, host.room.brain(robot), robot, robot], (event) => { if (event.type === 'end') cut = true; host.room.tell(game, event); }, random, 1);
  await game.play();
  const gone = () => host.news.findLast((one) => one.type === 'members')?.gone[1];
  await until(gone, 'いなくなる');
  cut = false;
  await until(() => guest.events.at(-1) === 'end', '終局が届く');
  cut = true;
  await until(gone, 'また、いなくなる');
  host.room.finish();
  assert.equal(host.room.names[1], null);
  cut = false;
  await until(() => host.room.names[1] === 'あ', 'つき直す');
  const before = guest.events.length;
  host.room.start();
  const next: Game = new Game([robot, host.room.brain(robot), robot, robot], (event) => host.room.tell(next, event), random, 1);
  await next.play();
  await until(() => guest.events.length > before + 1 && guest.events.at(-1) === 'end', '次の対局も、最後まで届く');
});

/** 人がつながったり、眠ったりする中継。asleep のあいだは、送れもしないし、届きもしない */
function sleepy(connect: Connect) {
  const line = { asleep: false, connect: ((topics, hear) => { const net = connect(topics, (topic, data) => { if (!line.asleep) hear(topic, data); }); return { get up() { return !line.asleep; }, close: net.close, send: (topic, data) => { if (!line.asleep) net.send(topic, data); } }; }) as Connect };
  return line;
}
type Friend = Awaited<ReturnType<typeof friend>>;
/** 残った人のうち 1 人が卓を引き継いで、もう 1 人が席についたら、続きを最後まで打つ */
async function inherit(left: [Friend, Friend]) {
  // ふだんは席の順だが、順番の間は 5 拍しかない。縮めた時計だと、遅いマシンでは、次の人が先に引き継ぐこともある
  const find = () => left.find(({ room, news }, i) => room.role === 'host' && left[1 - i]!.room.role === 'guest' && news.findLast((one) => one.type === 'members')?.gone.some((gone, seat) => !gone && room.names[seat] === left[1 - i]!.name));
  await until(find, '1 人が引き継いで、もう 1 人がついてくる');
  const one = find()!;
  const other = left.find((each) => each !== one)!;
  assert.ok(one.has('heir'));
  assert.deepEqual([one.room.rules, one.room.ai], [other.room.rules, other.room.ai], '卓の決まりも引き継ぐ');
  const { mark, seats, winds, spin } = one.mirror;
  const game: Game = new Game([robot, ...Array.from({ length: seats - 1 }, () => one.room.brain(robot))], async (event) => { one.room.tell(game, event); if (event.type === 'draw') await new Promise((done) => setTimeout(done, 1)); }, random, winds, spin);
  game.resume(mark!);
  assert.equal([...mark!.scores, mark!.sticks * 1000].reduce((a, b) => a + b), 100_000, '点は、なくならない');
  return { one, other, game, mark: mark!, over: game.play() };
}

for (const how of ['帰る', '黙って消える', '眠って、あとで起きる'] as const) test(`卓を持つ人が${how}と、残った人が引き継いで、最後まで打てる`, async () => {
  const { connect } = relay(() => false);
  const line = sleepy(connect);
  const [owner] = await pair();
  const host = await friend('しょうゆねこ', '主', line.connect, owner);
  host.room.agree({ ...STANDARD, bust: false }, true);
  await until(() => host.has('host'), '卓を出す');
  const a = await friend('しょうゆねこ', 'あ', connect);
  await until(() => a.has('guest'), '席につく');
  const b = await friend('しょうゆねこ', 'い', connect);
  await until(() => b.has('guest'), '席につく');
  host.room.start();
  let hands = 0;
  let left: typeof first.mark = null;
  const gone = new Error('いなくなった');
  const first: Game = new Game([robot, host.room.brain(robot), host.room.brain(robot), robot], async (event) => {
    // 本物の画面なら、閉じたら何も進まない
    if (host.has('ousted') || (left && how !== '眠って、あとで起きる')) throw gone;
    host.room.tell(first, event);
    if (event.type === 'deal') hands++;
    if (!left && hands > 1 && event.type === 'discard' && event.player === 2) { left = first.mark; if (how === '帰る') host.room.leave(); else line.asleep = true; }
    if (event.type === 'draw') await new Promise((done) => setTimeout(done, 1));
  }, random, 2);
  const broken = first.play().catch((error: unknown) => { if (error !== gone) throw error; });
  const { one, other, game, mark, over } = await inherit([a, b]);
  /** 前の卓の席から、引き継いだ人を 0 番にした席 */
  const at = (seat: number) => (seat - one.state.you + 4) % 4;
  const turned = (list: number[], me: number) => list.map((_, i) => list[(i + me) % 4]!);
  assert.deepEqual([mark.round, mark.honba, mark.sticks, mark.scores], [left!.round, left!.honba, left!.sticks, turned(left!.scores, one.state.you)], '抜けた局の始まりから');
  const asked = other.state.asks;
  await until(() => other.state.asks > asked, 'ついてきた人も、また打つ');
  assert.equal(other.state.you, at(one === a ? 2 : 1), '同じ席');
  if (how === '眠って、あとで起きる') {
    line.asleep = false;
    await until(() => host.has('ousted') && host.room.role === 'guest', '起きた人も、席に戻る');
    assert.equal(one.room.names[at(0)], '主');
  }
  await over;
  for (const each of how === '眠って、あとで起きる' ? [other, host] : [other]) {
    await until(() => each.events.at(-1) === 'end', '最後まで届く');
    assert.deepEqual(each.mirror.scores, turned(game.scores, each.state.you));
  }
  host.room.leave();
  await broken;
});

test('対局の外で卓を持つ人が帰ったら、残った人で部屋を続ける', async () => {
  const { connect } = relay(() => false);
  const [owner, other] = await pair();
  const host = await friend('なっとうとり', '主', connect, owner);
  await until(() => host.has('host'), '卓を出す');
  const guest = await friend('なっとうとり', 'あ', connect, other);
  await until(() => guest.has('guest'), '席につく');
  host.room.leave();
  await until(() => guest.has('host'), '自分の卓になる');
  assert.ok(!guest.has('heir'));
});

test('帰った人の卓が最後まで進んでも、終局は届かず、引き継げる', async () => {
  const { connect } = relay(() => false);
  const [owner, other] = await pair();
  // 1 拍を長くして、次の拍までに、帰った人の画面で対局が終わるようにする
  const host = await friend('かりんとう', '主', connect, owner, 4, 250);
  await until(() => host.has('host'), '卓を出す');
  const guest = await friend('かりんとう', 'あ', connect, other, 4, 250);
  await until(() => guest.has('guest'), '席につく');
  host.room.start();
  const game: Game = new Game([robot, host.room.brain(robot), robot, robot], (event) => host.room.tell(game, event), random, 1);
  const over = game.play();
  await until(() => guest.state.asks > 2, '打っている');
  host.room.leave();
  await over;
  await until(() => guest.has('heir'), '引き継ぐ');
  assert.ok(!guest.events.includes('end'));
});

test('帰った人の声が遅れて届いても、すぐに引き継ぐ', async () => {
  const { connect } = relay(() => false);
  let late = 0;
  const slow: Connect = (topics, hear) => { const net = connect(topics, hear); return { up: true, close: net.close, send: (topic, data) => { setTimeout(() => net.send(topic, data), topic.endsWith('/all') ? late++ % 14 : 0); } }; };
  const [owner, other] = await pair();
  const host = await friend('ゆずこしょう', '主', slow, owner);
  await until(() => host.has('host'), '卓を出す');
  const guest = await friend('ゆずこしょう', 'あ', connect, other);
  await until(() => guest.has('guest'), '席につく');
  host.room.start();
  const game: Game = new Game([robot, host.room.brain(robot), robot, robot], (event) => host.room.tell(game, event), random, 1);
  const over = game.play();
  await until(() => guest.state.asks > 2, '打っている');
  for (let i = 0; i < 14; i++) host.room.wake();
  host.room.leave();
  await until(() => guest.has('heir'), '引き継ぐ');
  // 黙って消えたときの道を通ったなら、先に「つなぎ直しています」が出ている
  assert.ok(!guest.has('lost'));
  await over;
});
