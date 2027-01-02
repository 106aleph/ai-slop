import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { blank, count, detail, only, parse as readRecord, summary } from './record.ts';
import { BOOK, bookFor } from './book.ts';
import { robot } from './ai.ts';
import { callBy, turnBy } from './habits.ts';
import { slots } from './band.ts';
import { chordOf, melodyOf, TUNES, tuneFor } from './tunes.ts';
import { hitOf, LAID, reachOf } from './cues.ts';
import { bake, EFFECTS, type Effect } from './effects.ts';
import { cry, KYUINS, landOf } from './sound.ts';
import { countOf, legendsOf, tierOf, winOf } from './fever.ts';
import { BLAZE, GAP, SPILL, swellOf } from './glare.ts';
import { Engine, type Mikiri } from './miai/engine.ts';
import { pai, Player, translate, type Mjai } from './miai/mjai.ts';
import { Game, type Brain, type Result } from './game.ts';
import { faceOf, readRules, STANDARD, type Rules } from './rules.ts';
import { evaluate, finals, payments, type Win } from './score.ts';
import { shanten, waits } from './shanten.ts';
import { countKinds, doraOf, inUse, kindOf, lay, nameOf, NORTH, parse, topRow, type Meld, type MeldType } from './tiles.ts';
import { type InstancedMesh, Matrix4, PerspectiveCamera, PointLight, Quaternion, Vector3 } from 'three';
import { MOMENTS, moments, type MomentName } from './moments.ts';
import { endOf, LAND, PAY, settle, STICKS } from './payout.ts';
import { acts, type ActName, type Pose } from './theatre.ts';
import { LAUNCH } from './launch.ts';
import { OMENS, pick, SURES, type SignName } from './signs.ts';
import { RANKS } from './ranks.ts';
import { LEGENDS, sampleOf, togetherOf } from './yakuman.ts';

let n = 2687;
const random = () => { n ^= n << 13; n ^= n >>> 17; n ^= n << 5; return (n >>> 0) / 2 ** 32; };
const shuffle = (list: number[]) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j]!, list[i]!]; } return list; };

test('ドラは、表示牌の次', () => {
  for (const [shown, dora] of [['1m', '2m'], ['9p', '1p'], ['4z', '1z'], ['7z', '5z'], ['5z', '6z']]) assert.equal(nameOf(doraOf(kindOf(parse(shown!)[0]!))), nameOf(kindOf(parse(dora!)[0]!)));
});

test('2 段の手牌は、ツモっても切っても、上の段の枚数が変わらない', () => {
  assert.deepEqual([13, 10, 7, 4, 1].map((held) => [topRow(held), topRow(held + 1)]), [[7, 7], [6, 6], [4, 4], [3, 3], [1, 1]]);
});

test('楽器の録音が、一覧と合っている', () => {
  const last = slots().at(-1)!;
  // 1 秒が 80 キロビットの mp3 なので、大きさから長さが分かる。ずれていたら、band.mjs を動かし忘れている
  const seconds = statSync(new URL('../../../docs/band/band.mp3', import.meta.url)).size * 8 / 80_000;
  assert.ok(Math.abs(seconds - (last.at + last.long + 0.5)) < 0.2, `${seconds} 秒`);
});

test('あがりの曲は、楽譜どおりに弾けて、続けて同じ曲にならない', () => {
  for (const { name, form, parts } of TUNES) {
    for (const { chords, tune } of form) {
      assert.equal(chords.length, tune.length, name);
      for (const bar of tune) { const { notes, total } = melodyOf(bar); assert.equal(total, 16, `${name}: ${bar}`); for (const [, , key] of notes) assert.ok(key > 62 && key < 88, `${name}: ${bar}`); }
      for (const chord of chords.flatMap((bar) => bar.split(' '))) assert.ok(chordOf(chord).notes.every(Number.isInteger) && chordOf(chord).third, `${name}: ${chord}`);
    }
    for (const { hits } of parts) assert.equal(hits.length % 16, 0, `${name}: ${hits}`);
  }
  for (let level = 0; level < 7; level++) assert.notEqual(tuneFor(level, 0), tuneFor(level, 1));
  assert.equal(new Set([0, 2, 6].flatMap((level) => [tuneFor(level, 0), tuneFor(level, 1)])).size, 6);
});

test('効果音は、どれも音が出て、同じ場面でも違う音になる', () => {
  const names = Object.keys(EFFECTS) as Effect[];
  assert.ok(names.reduce((sum, name) => sum + EFFECTS[name].ways, 0) > 140);
  for (const name of names) {
    const powers = new Set<number>();
    for (let way = 0; way < EFFECTS[name].ways; way++) {
      const wave = bake(name, way);
      // 1 つでも数でないものがあれば、足した答えも数でなくなる
      let power = 0;
      for (const x of wave) power += x * x;
      powers.add(power);
      assert.ok(Math.sqrt(power / wave.length) > 0.06, `${name} が小さいか、壊れている`);
      assert.ok(wave.slice(-64).every((x) => Math.abs(x) < 0.05), `${name} の終わりが、ぷつっと切れる`);
    }
    assert.equal(powers.size, EFFECTS[name].ways, `${name} に、同じ音がある`);
  }
  // 作ったのに、どこでも鳴らない音を残さない
  const source = ['fever.ts', 'match.ts', 'ranks.ts', 'result.ts', 'tell.ts', 'yakuman.ts'].map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join();
  const linked = new Set<string>([...OMENS, ...SURES, ...[1, 2, 3, 4].map(reachOf), ...Object.values(LAID).map(({ name }) => name)]);
  for (let tier = 2; tier <= 6; tier++) linked.add(hitOf(tier));
  for (const name of names) assert.ok(linked.has(name) || source.includes(`'${name}'`), `${name} は、どこでも鳴らない`);
});

test('シャンテン数と待ち', () => {
  for (const [hand, want] of [['123m456p789s1122z', 0], ['147m258p369s1234z', 6], ['19m19p19s1234567z', 0], ['1122m3344p5566s7z', 0], ['123456789m1234p', 0], ['1111m2222p3333s4z', 2], ['1111m111222333p', 0]] as const) assert.equal(shanten(countKinds(parse(hand)), 0), want, hand);
  const wait = (hand: string, melds = 0) => waits(countKinds(parse(hand)), melds).map(nameOf).join(' ');
  assert.equal(wait('1112345678999m'), '一萬 二萬 三萬 四萬 五萬 六萬 七萬 八萬 九萬');
  assert.equal(wait('19m19p19s1234567z').split(' ').length, 13);
  assert.equal(wait('23456m11z', 2), '一萬 四萬 七萬');
  assert.equal(wait('1111m111222333p'), '', '5 枚目を待っていても、テンパイとは言わない');
});

// 「1 枚引いて減る」「1 枚切って減らない」が、どこでも成り立つか。あがりの形から順に確かめたことになる
test('でたらめな手でも、シャンテン数のつじつまが合う', () => {
  for (let i = 0; i < 400; i++) {
    const melds = i % 5;
    const suits = i % 3 ? 136 : 72;
    const counts = countKinds(shuffle(Array.from({ length: suits }, (_, t) => t)).slice(0, 13 - melds * 3));
    const now = shanten(counts, melds);
    let best = 99;
    for (let kind = 0; kind < 34; kind++) {
      if (counts[kind]! === 4) continue;
      counts[kind]!++;
      const drawn = shanten(counts, melds);
      let kept = 99;
      for (let out = 0; out < 34; out++) if (counts[out]) { counts[out]!--; kept = Math.min(kept, shanten(counts, melds)); counts[out]!++; }
      assert.equal(kept, Math.max(0, drawn), '切ったあとの、いちばんよい形');
      best = Math.min(best, drawn);
      counts[kind]!--;
    }
    assert.ok(best === now - 1 || (now === 0 && best === 0), `${now} ${best}`);
  }
});

const meld = (type: MeldType, text: string): Meld => ({ type, tiles: parse(text) });
/** 手、あがり牌、条件から「役の名前 / 翻 符 もとの点」 */
function score(hand: string, tile: string, more: Partial<Win> = {}) {
  const tiles = parse(hand);
  const win = tiles.filter((t) => kindOf(t) === kindOf(parse(tile)[0]!)).at(-1)!;
  const found = evaluate({ hand: tiles, melds: [], tile: win, tsumo: false, round: 0, seat: 1, ...more });
  return found && `${found.yaku.map(({ name }) => name.replace(' ', '')).sort().join(' ')} / ${found.yakuman ? `役満${found.yakuman}` : `${found.han} ${found.fu}`}`;
}
const is = (got: string | null, yaku: string, rest: string) => assert.equal(got, `${yaku.split(' ').sort().join(' ')} / ${rest}`);

test('役と符', () => {
  is(score('234m345p45667899s', '6s'), '平和', '1 30');
  is(score('234m345p22456678s', '8s', { tsumo: true }), '断幺九 平和 門前清自摸和', '3 20');
  is(score('234m345p22456678s', '7s'), '断幺九', '1 40');
  is(score('112233m445566p77s', '7s'), '二盃口', '3 40');
  is(score('1122m3344p5566s77z', '7z'), '七対子', '2 25');
  is(score('223344m667788p55s', '4m', { riichi: 1 }), '立直 断幺九 平和 二盃口', '6 30');
  is(score('123789m123789p11s', '1p'), '純全帯幺九 平和', '4 30');
  is(score('123m123p12399s111z', '1s', { seat: 0 }), '混全帯幺九 三色同順 場風東 自風東', '6 40');
  is(score('123456789m234p55s', '4p'), '一気通貫 平和', '3 30');
  is(score('11m', '1m', { melds: [meld('pon', '222p'), meld('pon', '333s'), meld('pon', '444s'), meld('pon', '999p')] }), '対々和', '2 40');
  is(score('11m222p333444s555p', '5p'), '対々和 三暗刻', '4 50');
  is(score('11m222p333444s555p', '5p', { tsumo: true }), '四暗刻', '役満1');
  is(score('234m11p', '4m', { melds: [meld('pon', '555z'), meld('pon', '666z'), meld('chi', '789s')] }), '役牌白 役牌發', '2 30');
  is(score('77z', '7z', { melds: [meld('pon', '555z'), meld('pon', '666z'), meld('chi', '789s'), meld('chi', '123s')] }), '役牌白 役牌發 小三元 混一色 混全帯幺九', '7 40');
  is(score('19m19p19s12345677z', '1m'), '国士無双', '役満1');
  is(score('11123455678999m', '5m'), '九蓮宝燈', '役満1');
  is(score('22334466888s66z6z', '6z'), '緑一色', '役満1');
  is(score('11122233344555z', '5z'), '小四喜 字一色', '役満2');
  is(score('111222333444z55z', '5z', { tsumo: true }), '大四喜 字一色 四暗刻', '役満3');
  assert.equal(score('234m345p567s22p', '2p', { melds: [meld('chi', '678s')] })?.startsWith('断幺九'), true);
  assert.equal(score('123m345p56722s', '7s', { melds: [meld('chi', '678s')] }), null, '鳴いて役がなければ、あがれない');
  is(score('234m345p22456678s', '8s', { tsumo: true, rinshan: true, last: true }), '断幺九 平和 門前清自摸和 嶺上開花', '4 20');
  is(score('234m340p22456678s', '8s', { indicators: parse('1s'), under: parse('3m'), riichi: 1 }), '立直 断幺九 平和 ドラ 赤ドラ 裏ドラ', '7 30');
  is(score('234m340p22456678s', '8s', { under: parse('3m') }), '断幺九 平和 赤ドラ', '3 30');
  // 槓の符: 暗槓 1・9 が 32、明槓 2〜8 が 8。20 + 32 + 8 + 単騎 2 = 62
  is(score('234m22s', '2s', { melds: [meld('ankan', '1111p'), meld('minkan', '5555z'), meld('chi', '678s')] }), '役牌白', '1 70');
  // 連風牌の雀頭は 4 符。20 + 10 + 4 + 単騎 2 = 36
  is(score('234m345p567s678s11z', '1z', { seat: 0, riichi: 1 }), '立直', '1 40');
  // 高いほうの取り方を選ぶ（三暗刻ではなく一盃口と純チャンなど）
  is(score('111222333m99m123p', '3p'), '純全帯幺九 一盃口', '4 40');
});

test('点数', () => {
  const ron = (han: number, fu: number, dealer = false) => payments(Math.min(2000, fu * 2 ** (han + 2)), dealer, false).ron;
  assert.deepEqual([ron(1, 30), ron(1, 40), ron(2, 25), ron(2, 30), ron(3, 30), ron(4, 30), ron(4, 40)], [1000, 1300, 1600, 2000, 3900, 7700, 8000]);
  assert.deepEqual([ron(1, 30, true), ron(2, 30, true), ron(3, 40, true), ron(4, 30, true)], [1500, 2900, 7700, 11600]);
  assert.deepEqual(payments(20 * 2 ** 4, false, true), { ron: 0, dealer: 700, others: 400 });
  assert.deepEqual(payments(30 * 2 ** 3, false, true), { ron: 0, dealer: 500, others: 300 });
  assert.deepEqual(payments(2000, true, true), { ron: 0, dealer: 0, others: 4000 });
});

test('AI どうしで東風戦を打っても、牌も点もなくならない', async () => {
  const seen = new Map<string, number>();
  const say = (word: string) => seen.set(word, (seen.get(word) ?? 0) + 1);
  const count = (word: string) => seen.get(word) ?? 0;
  const start = performance.now();
  for (let i = 0; i < 12; i++) {
    const game: Game = new Game([robot, robot, robot, robot], (event) => {
      if (event.type === 'end') return;
      assert.equal(game.scores.reduce((a, b) => a + b) + game.sticks * 1000, 100000);
      const out = [...game.wall.slice(game.next, 136 - 14), ...game.wall.slice(122).filter((_, k) => ![12, 13, 10, 11].slice(0, game.kans).includes(k))];
      const tiles = [...out, ...game.players.flatMap((player, p) => [...game.held(p), ...player.melds.flatMap((meld) => meld.tiles), ...player.river.filter(({ called }) => !called).map(({ tile }) => tile)])];
      if (event.type === 'draw' || event.type === 'discard') assert.equal(new Set(tiles).size, 136, event.type);
      for (const { hand, drawn, melds } of game.players) assert.ok([13, 14].includes(hand.length + (drawn === null ? 0 : 1) + melds.length * 3));
      if (event.type === 'say') say(event.word);
      if (event.type === 'result') {
        const { deltas, flows, winners, title } = event.result;
        // 矢印を足し合わせると、リーチ棒のほかは、点の動きと同じになる
        const moved = [0, 1, 2, 3].map((seat) => flows.reduce((sum, { from, to, points }) => sum + (to === seat ? points : 0) - (from === seat ? points : 0), 0));
        assert.deepEqual(moved.map((sum, seat) => deltas[seat]! - sum), [0, 1, 2, 3].map((seat) => seat === winners[0]?.player ? game.sticks * 1000 : 0));
        assert.equal(deltas.reduce((a, b) => a + b), winners.length ? game.sticks * 1000 : 0);
        say('局');
        say(title);
        for (const { score } of winners) for (const { name } of score.yaku) say(name);
      }
    }, random);
    await game.play();
    assert.equal(game.scores.reduce((a, b) => a + b), 100000);
  }
  const hands = count('局');
  const wins = (count('ツモ') + count('ロン')) / 2;
  console.log(`${hands} 局、あがり ${wins}、${((performance.now() - start) / hands).toFixed(0)} ミリ秒/局`, Object.fromEntries([...seen].sort((a, b) => b[1] - a[1])));
  // 上手すぎず、下手すぎない範囲
  assert.ok(wins / hands > 0.55 && wins / hands < 0.98, `${wins / hands}`);
  for (const word of ['ポン', 'チー', '立直', '断幺九', '流局']) assert.ok(count(word) > 1, word);
});

/** 決めたとおりの山になる乱数。あとの分は、余りを番号順に置く */
function stacked(front: number[]): () => number {
  const want = [...front, ...Array.from({ length: 136 }, (_, tile) => tile).filter((tile) => !front.includes(tile))];
  const now = Array.from({ length: 136 }, (_, tile) => tile);
  const rolls: number[] = [];
  for (let i = 135; i > 0; i--) { const j = now.indexOf(want[i]!); [now[i], now[j]] = [now[j]!, now[i]!]; rolls.push((j + 0.5) / (i + 1)); }
  return () => rolls.shift() ?? 0;
}
test('同じ牌で 2 人があがれば、2 人ともあがり、積み棒は近い人だけがもらう。3 人なら、三家和で流れる', async () => {
  const tiles = parse('5p 34p678m234s567s88s 46p234m456m678s22s 67p234m345s678s33m');
  const pool = Array.from({ length: 136 }, (_, tile) => tile).filter((tile) => !tiles.includes(tile));
  const hands = [[tiles[0]!, ...pool.splice(0, 12)], ...[1, 14, 27].map((at) => tiles.slice(at, at + 13))];
  const front: number[] = [];
  for (let lap = 0; lap < 4; lap++) for (const hand of hands) front.push(...hand.slice(lap * 4, lap * 4 + (lap < 3 ? 4 : 1)));
  for (const count of [3, 2]) {
    const out: Brain = { turn: () => ({ type: 'discard', tile: tiles[0]! }), call: (_game, me, options) => options.ron && me <= count ? { type: 'ron' } : { type: 'pass' } };
    const game = new Game([out, out, out, out], () => {}, stacked(front));
    Object.assign(game, { honba: 1, sticks: 2 });
    const result = await game.hand();
    if (count === 3) { assert.deepEqual([result.title, result.aborted, result.winners.length], ['三家和', true, 0]); continue; }
    assert.deepEqual([result.title, result.aborted, result.from], ['ロン', false, 0]);
    assert.deepEqual(result.winners.map(({ player }) => player), [1, 2, 3].slice(0, count));
    assert.equal(result.deltas[0], -result.winners.reduce((sum, { points }) => sum + points, 0));
    assert.equal(result.deltas[1], result.winners[0]!.points + 2000);
    assert.equal(result.deltas[2], result.winners[1]!.points);
  }
});

test('ダブロンの見本は、2 人が同じ牌であがる', () => {
  for (const [name, count] of [['ダブロン', 2]] as const) {
    const wins = togetherOf(name)!;
    assert.equal(new Set(wins.map(({ seat }) => seat)).size, count);
    assert.equal(new Set(wins.map(({ tile }) => tile)).size, 1);
    const used = wins.flatMap(({ hand, tile }) => hand.filter((one) => one !== tile));
    assert.equal(new Set(used).size, count * 13);
    for (const win of wins) assert.ok(evaluate(win), name);
  }
  assert.equal(togetherOf('大三元'), null);
});

/** 下家（1 番）が白、發、中を順に鳴く。中を鳴かせるのは上家でも対面でもない 3 番 */
async function dragons(ron: boolean): Promise<Result> {
  const all = parse('5566777z234m9s135p');
  const mine = all.filter((tile) => kindOf(tile) !== 33 || tile % 4 < 2);
  const pool = Array.from({ length: 136 }, (_, tile) => tile).filter((tile) => !mine.includes(tile));
  const pull = (kind: number) => pool.splice(pool.findIndex((tile) => kindOf(tile) === kind), 1)[0]!;
  const first: Record<number, number[]> = { 0: [pull(31)], 1: mine, 2: [pull(32)], 3: [pull(33)] };
  const nine = pull(26);
  const junk = [...pool].filter((tile) => ![26, 31, 32, 33].includes(kindOf(tile)));
  for (const seat of [0, 2, 3]) while (first[seat]!.length < 13) first[seat]!.push(junk.splice((first[seat]!.length * 7) % junk.length, 1)[0]!);
  const front: number[] = [];
  for (let lap = 0; lap < 4; lap++) for (const seat of [0, 1, 2, 3]) front.push(...first[seat]!.slice(lap * 4, lap * 4 + (lap < 3 ? 4 : 1)));
  // 0 が白を切って鳴かれ、2 が發、2 が何か、3 が中。そのあと 2 が引く
  front.push(junk.pop()!, junk.pop()!, junk.pop()!, junk.pop()!, ...(ron ? [nine] : [junk.pop()!, junk.pop()!, junk.pop()!, nine]));
  const out = (kinds: number[]): Brain => ({
    turn: (game, me, options) => {
      if (options.tsumo) return { type: 'tsumo' };
      const held = game.held(me);
      const tile = kinds.map((kind) => held.find((one) => kindOf(one) === kind)).find((one) => one !== undefined);
      return { type: 'discard', tile: tile ?? game.players[me]!.drawn! };
    },
    call: (_game, me, options) => me !== 1 ? { type: 'pass' } : options.ron ? { type: 'ron' } : options.pon.length ? { type: 'pon', use: options.pon[0]! } : { type: 'pass' },
  });
  const game = new Game([out([31]), out([9, 11, 13]), out([32]), out([33])], () => {}, stacked(front));
  game.honba = 1;
  return game.hand();
}

test('包: 大三元を最後に鳴かせた人が、ツモなら全部、ロンなら半分払う', async () => {
  const tsumo = await dragons(false);
  assert.equal(tsumo.title, 'ツモ');
  assert.deepEqual(tsumo.deltas, [0, 32300, 0, -32300]);
  const ron = await dragons(true);
  assert.equal(ron.title, 'ロン');
  assert.deepEqual(ron.deltas, [0, 32300, -16300, -16000]);
  assert.equal(ron.winners[0]!.liable, 3);
});

test('最後の成績は、五捨六入して、合わせて 0 になる', () => {
  assert.deepEqual(finals([42500, 30500, 20600, 6400]), [33, 0, -9, -24]);
  assert.deepEqual(finals([25000, 25000, 25000, 25000]), [15, -5, -5, -5]);
});

test('Miai に見せる形: 牌の名前、隠す手牌、鳴き', async () => {
  assert.deepEqual(parse('1m0m9p0s1z5z6z7z').map(pai), ['1m', '5mr', '9p', '5sr', 'E', 'P', 'F', 'C']);
  const seen: Mjai[][] = [[], [], [], []];
  const miai = new Player((seat, events) => { seen[seat]!.push(...events); return Promise.resolve(null); });
  const game: Game = new Game([robot, robot, robot, robot], (event) => {
    miai.note(game, event);
    if (event.type === 'meld' && event.meld.type !== 'ankan') {
      const [one] = translate(game, event, 0);
      const own = one!.type === 'kakan' ? 4 : event.meld.tiles.length;
      assert.equal((one!.consumed as string[]).length, own - 1);
    }
  }, random);
  await game.play();
  await new Promise((done) => setTimeout(done, 20));
  for (const [seat, events] of seen.entries()) {
    assert.equal(events[0]!.type, 'start_kyoku');
    for (const event of events) {
      if (event.type === 'tsumo') assert.equal(event.pai === '?', event.actor !== seat);
      if (event.type === 'start_kyoku') for (const [i, hand] of (event.tehais as string[][]).entries()) assert.ok(hand.length === 13 && hand.every((name) => (name === '?') === (i !== seat)), 'ほかの人の手は見せない');
    }
  }
  // 答えは、今できることの中から選び直す
  const game2 = new Game([robot, robot, robot, robot], () => {}, random);
  game2.players = [0, 1, 2, 3].map(() => ({ hand: parse('123m456p1122z'), drawn: parse('5s')[0]!, melds: [], river: [], norths: [], riichi: 0, ippatsu: false, missed: false }));
  const obey = new Player(() => Promise.resolve({ type: 'reach_dahai', pai: '5s', tsumogiri: true }));
  obey.note(game2, { type: 'draw', player: 0, tile: parse('5s')[0]! });
  const options = { tsumo: false, riichi: parse('5s'), ankan: [], kakan: [], north: [], nine: false, discards: game2.held(0) };
  assert.deepEqual(await obey.turn(game2, 0, options), { type: 'discard', tile: parse('5s')[0], riichi: true });
});

test('和了の演出は、点が高いほど、長くて派手', () => {
  const tier = (han: number, fu: number) => tierOf({ basic: han >= 13 ? 8000 : han >= 11 ? 6000 : han >= 8 ? 4000 : han >= 6 ? 3000 : Math.min(2000, fu * 2 ** (han + 2)), yakuman: 0 });
  assert.deepEqual([tier(1, 30), tier(3, 30), tier(5, 30), tier(6, 30), tier(8, 30), tier(11, 30), tier(13, 30), tierOf({ basic: 8000, yakuman: 1 })], [0, 1, 2, 3, 4, 5, 6, 6]);
  // あがってから、結果の板で点を数え終わるまで。高いほど長い。待たせすぎない
  const length = [0, 1, 2, 3, 4, 5].map((one) => { const { freeze, peak, tail } = winOf(one); return freeze + peak + tail + (RANKS[['', '', '満貫', '跳満', '倍満', '三倍満'][one]!]?.show ?? 0) * 1000 + countOf(one, 3); });
  for (let i = 2; i < length.length; i++) assert.ok(length[i]! > length[i - 1]!, String(length));
  assert.ok(length[2]! < 5000 && length[5]! < 8500, String(length));
  assert.ok(countOf(6, 12) <= 1300);
  // 満貫に届かなければ、すぐ結果に進む
  for (const one of [0, 1]) assert.ok(winOf(one).freeze + winOf(one).peak + winOf(one).tail + countOf(one, 9) < 1000);
  // 名前が出てから、読む間はある
  for (const name of Object.keys(RANKS)) assert.ok(RANKS[name]!.show - RANKS[name]!.hit >= 1, name);
});

test('役満には、全部、その役だけの演出がある', () => {
  // 点の計算に出てくる役満の名前を、そのまま拾う。役満を足して演出を忘れたら、ここで落ちる
  const source = readFileSync(new URL('score.ts', import.meta.url), 'utf8');
  const names = new Set([...source.matchAll(/add\((?:great|big), .*, '(.+?)', 1\)/g)].map(([, name]) => name!));
  for (const name of ['国士無双', '数え役満']) { assert.ok(source.includes(`'${name}'`)); names.add(name); }
  assert.equal(names.size, 13);
  assert.deepEqual(Object.keys(LEGENDS).sort(), [...names].sort());
  assert.ok(Object.keys(LEGENDS).every((name) => Object.hasOwn(acts(), name)), '動きは legends.ts にある');
  for (const [name, { life, hit, still, cues }] of Object.entries(LEGENDS)) {
    assert.ok(hit > 4 && hit < still && still < life - 0.4 && life <= 11, name);
    for (const { at } of cues) assert.ok(at >= 0 && at < life - 0.2, `${name} の音 ${at}`);
    const win = sampleOf(name)!;
    assert.equal(win.hand.length + win.melds.length * 3, 14, name);
    const found = evaluate(win)!;
    assert.ok(found.title === name || found.yaku.some((one) => one.name === name), `${name} の見本: ${JSON.stringify(found)}`);
    assert.deepEqual(legendsOf(found), found.yakuman ? found.yaku.map((one) => one.name) : []);
  }
  assert.equal(sampleOf('満貫'), null);
  assert.equal(sampleOf('constructor'), null);
});

test('演出は、使い回さない。卓の中の演出に、平らな絵を重ねない', () => {
  const source = readFileSync(new URL('fever.ts', import.meta.url), 'utf8');
  // 1 つの演出を呼ぶのは、1 か所だけ
  for (const name of ['立直', '放銃', '聴牌', '待つ']) assert.equal(source.split(`#moment('${name}'`).length, 2, name);
  const win = source.slice(source.indexOf('async win('), source.indexOf('async #blackout('));
  assert.ok(!/#(?:title|word)\(/.test(win));
  // 先バレと同時のロンでは、字を出さない
  for (const [from, to] of [['  chance(', '  /** 自分が振り込んだ'], ['async #together(', '   * あがった瞬間']] as const) assert.ok(!/#(?:title|word|big|plain)\(/.test(source.slice(source.indexOf(from), source.indexOf(to))), from);
  // 1 つの演出は、どれか 1 つの場面にだけ入っている
  const pools = [OMENS, SURES];
  assert.equal(new Set(pools.flat()).size, pools.flat().length);
  for (const pool of pools) { let last: SignName | undefined; const seen = new Set<SignName>(); for (let i = 0; i < 200; i++) { const now = pick(pool, last); assert.notEqual(now, last); seen.add(now); last = now; } assert.equal(seen.size, pool.length); }
});

test('キュインは、場面ごとに鳴き方が違って、2 秒ほどで終わる', () => {
  for (const chirps of [0, 1, 3, 7, 8]) {
    const shapes = KYUINS.map((kind) => {
      const { land, cries } = cry(kind, chirps);
      const end = cries.at(-1)!;
      assert.equal(end.late, land);
      assert.ok(land >= 0 && land < 1 && land + end.length < 2.3, `${kind} ${chirps}`);
      for (const { late, from, to, rise, length } of cries) assert.ok(late >= 0 && late <= land && rise <= length && Math.min(from, to) >= 300 && Math.max(from, to) < 3600, `${kind} ${chirps}`);
      return JSON.stringify(cries);
    });
    assert.equal(new Set(shapes).size, KYUINS.length);
  }
});

test('キュイーンと伸びるところが、あがり牌の演出の決めどころより、遅れない', () => {
  for (let tier = 2; tier <= 6; tier++) assert.ok(landOf(tier - 2) * 1000 <= winOf(tier).peak, String(tier));
});

test('結果は 1 回だけ見せる。役と点は、演出の中では出さず、結果の板の上で数える', () => {
  const source = readFileSync(new URL('fever.ts', import.meta.url), 'utf8');
  const win = source.slice(source.indexOf('async win('), source.indexOf('async count('));
  assert.ok(!/points|\.yaku\b|toLocaleString/.test(win));
  assert.equal(readFileSync(new URL('result.ts', import.meta.url), 'utf8').split('fever.count(').length, 2);
});

test('鳴いた牌は、捨てた人のほうに横向きで置く', () => {
  const [a, b, c] = parse('555p') as [number, number, number];
  for (const [from, place] of [[1, 2], [2, 1], [3, 0]] as const) assert.equal(lay({ type: 'pon', tiles: [a, b, c], called: a, from }, 0).row.indexOf(a), place);
  const [x, y, z] = parse('345s') as [number, number, number];
  assert.deepEqual(lay({ type: 'chi', tiles: [x, y, z], called: y, from: 0 }, 1), { row: [y, x, z], added: -1 });
});

test('同じ点なら、数え役満より本物の役満', () => {
  is(score('111222333s99s555z', '9s', { tsumo: true, riichi: 1, ippatsu: true, indicators: parse('99s8s'), under: parse('8s8s8s') }), '四暗刻', '役満1');
});

test('半荘戦は、南 4 局まで続いて、西場で必ず終わる', async () => {
  const last: number[] = [];
  for (let i = 0; i < 6; i++) {
    let round = 0;
    const game: Game = new Game([robot, robot, robot, robot], () => { if (!game.over) ({ round } = game); }, random, 2);
    await game.play();
    assert.equal(game.scores.reduce((a, b) => a + b), 100000);
    // 南 4 局より前に終わるのは、誰かの点がなくなったときだけ
    assert.ok(round >= 7 || game.scores.some((score) => score < 0), `${round}: ${game.scores}`);
    assert.ok(round < 12);
    last.push(round);
  }
  assert.ok(Math.max(...last) >= 7, String(last));
});

test('成績は、おかしなものを除いて、平均と順位を出す', () => {
  const ranking = (scores: number[], spin = 0) => Object.assign(new Game([], undefined, undefined, 1, spin), { scores }).ranking();
  assert.deepEqual(ranking([25000, 25000, 30000, 20000]), [2, 0, 1, 3], '同じ点なら、起家に近いほうが上');
  assert.deepEqual(ranking([25000, 25000, 30000, 20000], 1), [2, 1, 0, 3]);
  assert.deepEqual(readRecord('[{"place":1,"score":40000,"winds":1},{"place":9,"score":1,"winds":1},null,"x"]'), [{ place: 1, score: 40000, winds: 1 }]);
  assert.deepEqual([readRecord('{'), readRecord(null), readRecord('{}')], [[], [], []]);
  assert.equal(summary([]), '');
  assert.equal(summary([{ place: 1, score: 41200, winds: 1 }, { place: 4, score: -300, winds: 2 }]), '2 戦　平均 2.50 位');
});

test('満貫確定: どの待ちでも満貫に届くときだけ。裏ドラは数えない', () => {
  const game = new Game([robot, robot, robot, robot]);
  game.players = [0, 1, 2, 3].map(() => ({ hand: [], drawn: null, melds: [], river: [], norths: [], riichi: 0, ippatsu: false, missed: false }));
  const me = game.players[1]!;
  const set = (hand: string, riichi: 0 | 1, indicators: string, under = '') => { me.hand = parse(hand); me.riichi = riichi; Object.defineProperties(game, { indicators: { value: parse(indicators), configurable: true }, under: { value: parse(under), configurable: true } }); return game.promised(1); };
  // 清一色の両面待ち
  assert.equal(set('1112345678889m', 0, '1z')?.title, '跳満');
  // 立直だけでは届かず、裏ドラがあっても、確定とは言わない
  assert.equal(set('234m345p67s555s88p'.replace('67s555s', '67555s'), 1, '9m', '7p')?.title, '');
  // 役のない待ちがある
  assert.equal(set('123m456p78922s44z', 0, '1m'), null);
  // まだ聴牌していない
  assert.equal(set('147m258p369s1234z', 0, '1m'), null);
});

test('Miai は、席ごとに選んだ打ち方で始まる', () => {
  const made: string[] = [];
  const memory: string[] = [''];
  const keep = (text: string) => memory.push(text) - 1;
  const core = {
    HEAPU8: new Uint8Array(16), _malloc: () => keep(''), _free: () => {}, _mikiri_last_error: () => 0, _mikiri_model_load_bytes: () => 1, _mikiri_session_destroy: () => {},
    _mikiri_session_create_v2: (_model: number, seat: number, _east: number, bot: number) => { made.push(`${seat}${memory[bot]}`); return seat + 1; },
    _mikiri_session_feed_json: () => keep('{"acted":false}'),
    UTF8ToString: (at: number) => memory[at]!, stringToUTF8: (text: string, at: number) => { memory[at] = text; }, lengthBytesUTF8: (text: string) => text.length,
  } satisfies Mikiri;
  new Engine(core, new Uint8Array(1)).start(true, ['B', 'C', 'B', 'A']);
  assert.deepEqual(made, ['0B', '1C', '2B', '3A']);
});

test('3 人: 牌も点もなくならず、チーはなく、北を抜く', async () => {
  const seen = new Map<string, number>();
  const say = (word: string) => seen.set(word, (seen.get(word) ?? 0) + 1);
  const count = (word: string) => seen.get(word) ?? 0;
  for (let i = 0; i < 16; i++) {
    const game: Game = new Game([robot, robot, robot], (event) => {
      if (event.type === 'end') return;
      assert.equal(game.scores.reduce((a, b) => a + b) + game.sticks * 1000, 105000);
      const spent = new Set([...Array(game.next).keys(), ...game.spent]);
      assert.equal(spent.size, game.next + game.kans + game.norths, '同じ牌を 2 度引かない');
      // 表示牌の場所の牌は、誰も引かない
      assert.ok([...game.indicators, ...game.under].every((tile) => !spent.has(game.wall.indexOf(tile))));
      const tiles = [...game.wall.filter((_, at) => !spent.has(at)), ...game.players.flatMap((player, p) => [...game.held(p), ...player.norths, ...player.melds.flatMap((meld) => meld.tiles), ...player.river.filter(({ called }) => !called).map(({ tile }) => tile)])];
      if (event.type === 'draw' || event.type === 'discard') { assert.equal(tiles.length, 108); assert.equal(new Set(tiles).size, 108); assert.ok(tiles.every((tile) => inUse(kindOf(tile), 3))); }
      for (const { hand, drawn, melds } of game.players) assert.ok([13, 14].includes(hand.length + (drawn === null ? 0 : 1) + melds.length * 3));
      if (event.type === 'say') say(event.word);
      if (event.type === 'result') {
        const { deltas, flows, winners, title } = event.result;
        const moved = deltas.map((_, seat) => flows.reduce((sum, { from, to, points }) => sum + (to === seat ? points : 0) - (from === seat ? points : 0), 0));
        assert.deepEqual(moved.map((sum, seat) => deltas[seat]! - sum), [0, 1, 2].map((seat) => seat === winners[0]?.player ? game.sticks * 1000 : 0));
        say(title === '流局' ? '流局' : winners.length ? 'あがり' : 'ほか');
        for (const { score } of winners) for (const { name } of score.yaku) say(name);
      }
    }, random, i % 2 ? 2 : 1);
    await game.play();
    assert.equal(game.scores.length, 3);
    assert.equal(game.scores.reduce((a, b) => a + b), 105000);
  }
  assert.equal(count('チー'), 0);
  for (const word of ['四家立直', '四風連打', '三家和']) assert.equal(count(word), 0, word);
  for (const word of ['北', 'ポン', '立直', 'あがり', '流局', '抜きドラ']) assert.ok(count(word) > 1, word);
});

test('3 人: 抜いた北はドラで、役にはならない。一萬の次が九萬', () => {
  assert.deepEqual(['1m', '9m', '9p', '4z'].map((shown) => nameOf(doraOf(kindOf(parse(shown)[0]!), 3))), ['九萬', '一萬', '一筒', '東']);
  const three = { seats: 3, riichi: 1 } as const;
  is(score('999m345p22456678s', '8s', { ...three, norths: 2, indicators: parse('1m') }), '立直 抜きドラ ドラ', '6 40');
  // 西が表示されていれば、抜いた北は 1 枚で 2 つ分
  is(score('234p345p22456678s', '8s', { ...three, norths: 2, indicators: parse('3z') }), '立直 平和 断幺九 抜きドラ ドラ', '7 30');
  assert.equal(score('123p345p56722s', '7s', { seats: 3, norths: 1, melds: [meld('pon', '888s')] }), null, '北だけでは、あがれない');
});

/** 決まった手を持たせて、親（0 番）に北を抜かせる */
async function pulled(call: 'ron' | 'pass') {
  const first = [parse('19m19p147s123567z'), parse('111p222p333p444s4z'), parse('19p258s369p1122z5z')];
  const used = new Set<number>();
  // 同じ牌を 2 人に配らない
  const hands = first.map((hand, seat) => hand.slice(0, 13).map((tile) => { const kind = kindOf(seat === 0 && tile === hand[12] ? 120 : tile); const one = [0, 1, 2, 3].map((n) => kind * 4 + n).find((t) => !used.has(t))!; used.add(one); return one; }));
  const front: number[] = [];
  for (let lap = 0; lap < 4; lap++) for (const seat of [0, 1, 2]) front.push(...hands[seat]!.slice(lap * 4, lap * 4 + (lap < 3 ? 4 : 1)));
  const want = [...front, ...Array.from({ length: 136 }, (_, tile) => tile).filter((tile) => inUse(kindOf(tile), 3) && !front.includes(tile))];
  const now = Array.from({ length: 136 }, (_, tile) => tile).filter((tile) => inUse(kindOf(tile), 3));
  const rolls: number[] = [];
  for (let i = 107; i > 0; i--) { const j = now.indexOf(want[i]!); [now[i], now[j]] = [now[j]!, now[i]!]; rolls.push((j + 0.5) / (i + 1)); }
  const asked: string[] = [];
  const brain: Brain = {
    turn: (_game, _me, { north, tsumo, discards }) => tsumo ? { type: 'tsumo' } : north.length ? { type: 'north', tile: north[0]! } : { type: 'discard', tile: discards.at(-1)! },
    call: (game, me, options) => { if (options.ron) asked.push(`${me} ${nameOf(kindOf(options.tile))} ${game.players[0]!.norths.length}`); return { type: options.ron ? call : 'pass' }; },
  };
  const game = new Game([brain, brain, brain], () => {}, () => rolls.shift() ?? 0);
  const result = await game.hand();
  return { game, result, asked };
}

test('3 人: 抜いた北でロンできる。見送ったら、抜いた人が代わりを引く', async () => {
  const { result, asked } = await pulled('ron');
  assert.equal(asked[0], '1 北 1');
  assert.deepEqual([result.title, result.from, result.winners[0]!.player], ['ロン', 0, 1]);
  assert.ok(!result.winners[0]!.score.yaku.some(({ name }) => name === '槍槓'));
  const passed = await pulled('pass');
  assert.equal(passed.asked[0], '1 北 1');
  assert.ok(passed.game.players[0]!.norths.length >= 1);
  assert.notEqual(passed.result.winners[0]?.tile !== undefined && kindOf(passed.result.winners[0].tile), NORTH);
});

test('3 人: 流局は 2,000 点を分け合い、最後の成績は 40,000 点を引く', async () => {
  // テンパイしても、あがらない人たち
  const idle: Brain = { turn: (game, me, options) => robot.turn(game, me, { ...options, tsumo: false, nine: false }), call: () => ({ type: 'pass' }) };
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const { title, tenpai, deltas } = await new Game([idle, idle, idle], () => {}, random).hand();
    if (title !== '流局') continue;
    const count = tenpai.filter(Boolean).length;
    assert.deepEqual(deltas, tenpai.map((one) => count % 3 === 0 ? 0 : one ? 2000 / count : -2000 / (3 - count)));
    seen.add(String(count));
  }
  assert.ok(seen.has('1') && seen.has('2'), [...seen].join());
  assert.deepEqual(finals([52300, 40000, 12700]), [27, 0, -27]);
  assert.deepEqual(finals([35000, 35000, 35000]), [10, -5, -5]);
});

test('3 人: 上家から鳴いた牌は、左に横向きで置く', () => {
  const [a, b, c] = parse('555p') as [number, number, number];
  for (const [seat, from, place] of [[0, 1, 2], [0, 2, 0], [1, 2, 2], [1, 0, 0], [2, 0, 2], [2, 1, 0]] as const) assert.equal(lay({ type: 'pon', tiles: [a, b, c], called: a, from }, seat, 3).row.indexOf(a), place, `${seat} ${from}`);
});

test('3 人の成績は、4 人の成績と分けて数える', () => {
  const games = readRecord('[{"place":1,"score":40000,"winds":1},{"place":3,"score":9000,"winds":1,"seats":3},{"place":2,"score":1,"winds":1,"seats":5}]');
  assert.equal(games.length, 2);
  assert.equal(summary(only(games, 3)), '1 戦　平均 3.00 位');
  assert.equal(summary(only(games, 4)), '1 戦　平均 1.00 位');
});

test('3 人: Miai には 3 席分だけ見せて、北抜きの答えを受け取る', async () => {
  const seen: Mjai[][] = [[], [], [], []];
  const miai = new Player((seat, events) => { seen[seat]!.push(...events); return Promise.resolve(events.at(-1)!.type === 'tsumo' && events.at(-1)!.actor === seat ? { type: 'kita', actor: seat, pai: 'N' } : null); });
  // 1 回では、北が 1 枚も来ないこともある
  for (let i = 0; i < 4; i++) {
    const game: Game = new Game([miai, robot, robot], (event) => miai.note(game, event), random);
    await game.play();
  }
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(seen.map(({ length }) => length > 0), [true, true, true, false]);
  const starts = seen[0]!.filter(({ type }) => type === 'start_kyoku');
  for (const { scores, tehais, kyoku, oya } of starts) { assert.equal((scores as number[]).length, 3); assert.equal((tehais as string[][]).length, 3); assert.equal(kyoku, Number(oya) + 1); }
  assert.ok(seen[0]!.some(({ type, actor, pai }) => type === 'kita' && actor === 0 && pai === 'N'));
});

test('画面にあふれる光は、役が高いほど強い。大きく光るのは 1 回で、あとは引くだけ', () => {
  for (const steps of [SPILL, BLAZE]) for (let i = 1; i < steps.length; i++) assert.ok(steps[i]! > steps[i - 1]!);
  // 満貫より下は、満貫の半分も光らない
  assert.ok(SPILL[1] < SPILL[2] / 2 && BLAZE[1] < BLAZE[2] / 2);
  // 光に敏感な人のため、1 秒に 3 回より多くは光らせない
  assert.ok(GAP > 1000 / 3);
  const curve = Array.from({ length: 200 }, (_, i) => swellOf(i * 10));
  const top = curve.indexOf(Math.max(...curve));
  assert.ok(curve.every((one, i) => !i || (i <= top ? one >= curve[i - 1]! : one <= curve[i - 1]!)));
  assert.ok(curve.at(-1)! < 0.01);
  assert.equal(swellOf(-1), 0);
});

/** 卓の下に隠れている、牌の写し */
const below = (): Pose[] => Array.from({ length: 136 }, () => ({ at: new Vector3(0, -3, 0), turn: new Quaternion(), size: 1, held: false }));
test('演出のカメラとあがり牌は、行ったり来たりしない。画面酔いの元になるため', () => {
  const all = acts();
  const home = new PerspectiveCamera(34, 1.58, 0.5, 200);
  home.position.set(0, 37, 28);
  home.lookAt(0, 0, 0);
  home.updateMatrixWorld();
  const seat = (): Pose => ({ at: new Vector3(1, 0.4, -2), turn: new Quaternion(), size: 1, held: false });
  for (const name of Object.keys(all) as ActName[]) for (const tier of [2, 6]) {
    // 鼓動や、何度も叩くところも入る長さで、コマごとの動く向きを見る。逆を向いた回数を数える
    const [rank, legend] = [RANKS[name], LEGENDS[name]];
    const life = legend ? legend.life : rank ? rank.show + 4 : 2.6;
    const marks: { last?: Vector3; way?: Vector3; turns: number }[] = [{ turns: 0 }, { turns: 0 }, { turns: 0 }];
    for (let t = 0; t <= life; t += 1 / 60) {
      const eye = home.clone();
      const tiles = [seat()];
      all[name].draw({ t, life, hold: true, tall: 800, hero: 0, hand: [0], tiles, copies: below(), seat: seat(), home, eye, start: home, lights: [new PointLight(), new PointLight()], still: false, room: () => {} });
      const spots = [eye.position, new Vector3(0, 0, -10).applyQuaternion(eye.quaternion), tiles[0]!.at.clone().setX(tiles[0]!.size * 4)];
      for (const [i, mark] of marks.entries()) {
        const way = mark.last ? spots[i]!.clone().sub(mark.last) : new Vector3();
        if (way.length() > 1e-3) { if (mark.way && way.dot(mark.way) < 0) mark.turns++; mark.way = way; }
        mark.last = spots[i]!.clone();
      }
    }
    // 近づいて、離れる 1 往復まで
    assert.deepEqual(marks.map(({ turns }) => turns <= 2), [true, true, true], `${name} ${tier} ${marks.map(({ turns }) => turns)}`);
  }
  // 画面ごと動かす仕組みも、置かない
  const source = readFileSync(new URL('fever.ts', import.meta.url), 'utf8');
  assert.ok(!/style\.transform|shake|jolt/.test(source));
});

const around = (i: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (i * Math.PI) / 2);
const flows = [{ from: around(1), to: around(0), points: 8000 }, { from: null, to: around(0), points: 1000 }];
test('点棒は、お釣りも入れて、いちばん少ない本数でやり取りして、数字が止まるまでに着く', () => {
  const said = (points: number) => { const { pay, back } = settle(points); return `${pay.join(' ')}${back.length ? ` / ${back.join(' ')}` : ''}`; };
  assert.deepEqual([300, 1000, 2000, 3900, 7700, 8000, 12_000, 48_000].map(said), ['100 100 100', '1000', '1000 1000', '5000 / 1000 100', '5000 1000 1000 500 100 100', '10000 / 1000 1000', '10000 1000 1000', '10000 10000 10000 10000 10000 / 1000 1000']);
  // ほかの払い方を全部試しても、これより少なくならない
  const least = new Map([[0, 0]]);
  for (let n = 1, edge = [0]; n <= 11; n++) edge = edge.flatMap((sum) => STICKS.flatMap((stick) => [sum + stick, sum - stick])).filter((sum) => Math.abs(sum) <= 60_000 && !least.has(sum) && least.set(sum, n));
  for (let points = 100; points <= 48_000; points += 100) {
    const { pay, back } = settle(points);
    const sum = (sticks: readonly number[]) => sticks.reduce((all, one) => all + one, 0);
    assert.equal(sum(pay) - sum(back), points);
    assert.equal(pay.length + back.length, least.get(points), `${points}`);
  }
  const moment = moments().点棒;
  const home = new PerspectiveCamera(34, 1.58, 0.5, 200);
  const flying = (t: number, still = false) => {
    moment.draw({ t, life: PAY.life, marks: [], flock: [], tiles: [], goal: [], way: around(0), n: 2, color: 0xffffff, rivals: [], flows, tall: 800, still, lights: [new PointLight(), new PointLight()], room: () => {}, home });
    const mesh = moment.props.children[0] as InstancedMesh;
    const matrix = new Matrix4();
    return Array.from({ length: mesh.count }, (_, i) => { mesh.getMatrixAt(i, matrix); return matrix.getMaxScaleOnAxis(); }).filter((size) => size > 0).length;
  };
  // 8,000 点は 10,000 点棒 1 本、供託の立直棒は 1 本。着いてから、お釣りが 2 本
  assert.equal(flying(0.35), 2);
  assert.equal(flying(PAY.back + 0.35), 2);
  for (const t of [0, PAY.leave, LAND.to, endOf(flows), PAY.life]) assert.equal(flying(t), 0, `${t}`);
  assert.equal(flying(0.35, true), 0);
  assert.equal(endOf([{ from: 1, points: 2000 }]), LAND.to);
});

test('対局の途中の演出は、手牌を大きく動かさず、終われば元の場所に戻る。動きを減らす設定では、牌が動かない', () => {
  const all = moments();
  const home = new PerspectiveCamera(34, 1.58, 0.5, 200);
  home.position.set(0, 37, 28);
  home.lookAt(0, 0, 0);
  const poses = (): Pose[] => Array.from({ length: 136 }, (_, i) => ({ at: new Vector3((i % 17) * 1.03 - 8, 0.4, (i >> 4) * 1.5 - 6), turn: new Quaternion(), size: 1, held: i > 122 }));
  const lights = [new PointLight(), new PointLight()];
  for (const name of Object.keys(MOMENTS) as MomentName[]) for (const still of [false, true]) for (const n of [1, 3]) {
    const life = MOMENTS[name];
    const flock = name === '聴牌' ? [123, 124, 125, 126] : [40, 41, 42, 43, 44];
    for (let t = 0; t < life + 0.02; t += 0.02) {
      const [tiles, goal] = [poses(), poses()];
      let bright = 1;
      for (const light of lights) light.intensity = 0;
      const now = Math.min(life, t);
      all[name].draw({ t: now, life, marks: [7, 8, 9], flock, tiles, goal, way: new Quaternion(), n, color: 0xff3b6b, rivals: [0, 1, 2].map((i) => ({ way: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), i * 1.57), color: 0x2fa8ff })), flows, tall: 800, still, lights, room: (one) => { bright = one; }, home });
      const label = `${name} ${still} ${now}`;
      for (const [i, { at, turn, held }] of tiles.entries()) {
        assert.ok([...at.toArray(), ...turn.toArray()].every(Number.isFinite), label);
        if (still || held) assert.ok(at.distanceTo(goal[i]!.at) < (still ? 1e-6 : 0.2), label);
        if (now === life) assert.ok(at.distanceTo(goal[i]!.at) < 1e-3 && turn.angleTo(goal[i]!.turn) < 1e-2, `${label} ${i}`);
      }
      if (now === life) assert.ok(Math.abs(bright - 1) < 1e-6 && lights.every(({ intensity }) => Math.abs(intensity) < 1e-6), label);
    }
  }
});

test('流局しても、捨て牌は表のまま', () => {
  const all = moments();
  const home = new PerspectiveCamera(34, 1.58, 0.5, 200);
  // 卓に寝かせて、表を上に向けた牌
  const poses = (): Pose[] => Array.from({ length: 136 }, (_, i) => ({ at: new Vector3((i % 17) * 1.03 - 8, 0.4, (i >> 4) * 1.5 - 6), turn: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2), size: 1, held: false }));
  for (const name of ['流局', '途中流局', '流し満貫'] as const) for (let t = 0; t <= MOMENTS[name]; t += 0.02) {
    const tiles = poses();
    all[name].draw({ t, life: MOMENTS[name], marks: [], flock: tiles.map((_, i) => i), tiles, goal: poses(), way: new Quaternion(), n: 1, color: 0xffffff, rivals: [], flows: [], tall: 800, still: false, lights: [new PointLight(), new PointLight()], room: () => {}, home });
    for (const { turn } of tiles) assert.ok(new Vector3(0, 0, 1).applyQuaternion(turn).y > 0.5, `${name} ${t}`);
  }
});

test('卓の中の演出は、あがり牌がいつも見えて、終われば元の場所に戻る', () => {
  const all = acts();
  const poses = (): Pose[] => Array.from({ length: 136 }, (_, i) => ({ at: new Vector3((i % 17) * 1.03 - 8, 0.4, (i >> 4) * 1.5 - 6), turn: new Quaternion(), size: 1, held: i > 122 }));
  const lights = [new PointLight(), new PointLight()];
  for (const [w, h] of [[1180, 746], [390, 760]] as const) {
    const home = new PerspectiveCamera(34, w / h, 0.5, 200);
    const [pitch, far] = w < h ? [1.3, 78] : [0.92, 46];
    home.position.set(0, Math.sin(pitch) * far, Math.cos(pitch) * far);
    home.lookAt(0, 0, 0);
    home.updateMatrixWorld();
    for (const name of Object.keys(all) as ActName[]) for (const tier of [2, 3, 4, 5, 6]) for (const still of [false, true]) {
      // 役満の入り口は、牌が画面の外へ飛んでいくのが仕事。下で別に確かめる
      if (name === '打ち上げ') continue;
      const [rank, legend] = [RANKS[name], LEGENDS[name]];
      // 点数の名前と役満の演出は、手の高さでは変わらない。あがり牌は、終わりの少し前に、元の場所へ帰る
      if ((rank || legend) && tier < 6) continue;
      const life = legend?.life ?? (rank ? rank.show + 3 : 2.3);
      const cue = (legend ?? rank)?.hit ?? 0.85;
      const win = legend && sampleOf(name)!;
      const hero = win?.tile ?? 40;
      const hand = win ? [...win.hand, ...win.melds.flatMap((meld) => meld.tiles)] : [hero];
      let bright = 0;
      const play = (t: number, hold: boolean) => {
        const eye = home.clone();
        const tiles = poses();
        const seat = poses()[hero]!;
        all[name].draw({ t, life, hold, tall: h, hero, hand, tiles, copies: below(), seat, home, eye, start: home, lights, still, room: (one) => { bright = one; } });
        eye.updateMatrixWorld();
        return { eye, tiles };
      };
      const label = `${name} ${tier} ${w} ${still}`;
      for (let t = 0; t <= life; t += 0.05) {
        const { eye, tiles } = play(t, true);
        for (const { at, turn, size } of tiles) assert.ok([...at.toArray(), ...turn.toArray(), size].every(Number.isFinite), label);
        if (still) { assert.ok(eye.position.equals(home.position), label); continue; }
        if (t < cue + 0.7 || (rank && t > rank.show - 0.5) || (legend && t > life - 0.6)) continue;
        // 画面の中にあって、ほかの牌に隠れない
        const won = tiles[hero]!;
        const seen = won.at.clone().project(eye);
        assert.ok(Math.abs(seen.x) < 0.85 && Math.abs(seen.y) < 0.85, `${label} ${t} ${seen.x} ${seen.y}`);
        // 下に出る名前が、あがり牌に重ならない。牌の縦の半分は 0.68、名前の真ん中は、上から 0.885 のところ
        if (rank || legend) {
          const foot = won.at.clone().addScaledVector(new Vector3(0, 1, 0).applyQuaternion(eye.quaternion), -0.68 * won.size).project(eye);
          const top: number = 0.885 - Math.min(0.13, (w * 0.8) / Math.max(3, name.length) / h) / 2;
          assert.ok((1 - foot.y) / 2 < top + 0.005, `${label} ${t} ${(1 - foot.y) / 2} ${top}`);
        }
        const way = won.at.clone().sub(eye.position);
        for (const [i, { at, held }] of tiles.entries()) {
          if (i === hero || held) continue;
          const along = at.clone().sub(eye.position).dot(way) / way.lengthSq();
          if (along < 0.95) assert.ok(at.distanceTo(eye.position.clone().addScaledVector(way, along)) > 0.6, `${label} ${t} ${i}`);
        }
      }
      if (still) continue;
      const { eye, tiles } = play(life, false);
      assert.ok(eye.position.distanceTo(home.position) < 1e-6 && Math.abs(bright - 1) < 1e-6, label);
      for (const [i, { at, turn, size }] of poses().entries()) assert.ok(tiles[i]!.at.distanceTo(at) < 1e-3 && Math.abs(tiles[i]!.size - size) < 1e-6 && tiles[i]!.turn.angleTo(turn) < 1e-3, `${label} ${i}`);
      assert.ok(lights.every(({ intensity }) => Math.abs(intensity) < 1e-6), label);
    }
  }
});

test('拡大するのは、役満のムービーの中だけ。満貫から三倍満と、打ち上げと、対局の途中では、大きさが変わらない。あがったときの、ほかの牌も崩さない', () => {
  const all = acts();
  const home = new PerspectiveCamera(34, 1.58, 0.5, 200);
  home.position.set(0, 37, 28);
  home.lookAt(0, 0, 0);
  const lights = [new PointLight(), new PointLight()];
  const poses = (): Pose[] => Array.from({ length: 136 }, (_, i) => ({ at: new Vector3((i % 17) * 1.03 - 8, 0.4, (i >> 4) * 1.5 - 6), turn: new Quaternion(), size: 1, held: i > 122 }));
  for (const name of ['満貫', '跳満', '倍満', '三倍満', '打ち上げ'] as const) for (const hero of [40, 130]) {
    const life = name === '打ち上げ' ? LAUNCH.life : RANKS[name]!.show + 5;
    let high = -Infinity;
    for (let t = 0; t <= life; t += 0.05) {
      const [eye, tiles, seat] = [home.clone(), poses(), poses()[hero]!];
      all[name].draw({ t, life, hold: name === '打ち上げ', tall: 800, hero, hand: [hero, 41, 42], tiles, copies: below(), seat, home, eye, start: home, lights, still: false, room: () => {} });
      const label = `${name} ${hero} ${t}`;
      assert.ok(tiles.every(({ size }) => size <= 1 + 1e-6), label);
      for (const [i, { at, turn }] of poses().entries()) if (i !== hero && !(name === '打ち上げ' && i > 122)) assert.ok(tiles[i]!.at.distanceTo(at) < 1e-6 && tiles[i]!.turn.angleTo(turn) < 1e-3, `${label} ${i}`);
      if (name === '打ち上げ') {
        // カメラは寄らない。牌は、上へ飛ぶだけで、戻らない
        assert.ok(eye.position.length() > home.position.length() * 0.78, label);
        const up = tiles[hero]!.at.clone().sub(seat.at).dot(hero > 122 ? new Vector3(0, 1, 0).applyQuaternion(home.quaternion) : new Vector3(0, 1, 0));
        assert.ok(up >= high - 1e-6, label);
        high = up;
      } else {
        assert.ok(eye.position.distanceTo(home.position) < 1e-6 && eye.quaternion.angleTo(home.quaternion) < 1e-3, label);
        assert.ok(tiles[hero]!.at.distanceTo(seat.at) < 1e-6, label);
      }
    }
    if (name === '打ち上げ') assert.ok(high > 15);
  }
  // 役満のムービーは、別の舞台で流れる。終わったら、あがったときのままの卓に戻っている
  for (const name of [...Object.keys(LEGENDS), '役満'] as (keyof typeof all)[]) {
    const [eye, tiles] = [home.clone(), poses()];
    all[name].draw({ t: 9, life: 9, hold: false, tall: 800, hero: 40, hand: [40, 41, 42], tiles, copies: below(), seat: poses()[40]!, home, eye, start: home, lights, still: false, room: () => {} });
    assert.ok(eye.position.distanceTo(home.position) < 1e-6 && eye.quaternion.angleTo(home.quaternion) < 1e-3, name);
    for (const [i, { at, turn, size }] of poses().entries()) assert.ok(tiles[i]!.at.distanceTo(at) < 1e-6 && tiles[i]!.turn.angleTo(turn) < 1e-3 && tiles[i]!.size === size, `${name} ${i}`);
  }
  const middle = moments();
  for (const name of Object.keys(MOMENTS) as MomentName[]) for (let t = 0; t <= MOMENTS[name]; t += 0.05) {
    const tiles = poses();
    middle[name].draw({ t, life: MOMENTS[name], marks: [7, 8, 9], flock: [123, 124, 125], tiles, goal: poses(), way: new Quaternion(), n: 3, color: 0xffffff, rivals: [0, 1, 2].map(() => ({ way: new Quaternion(), color: 0xffffff })), flows, tall: 800, still: false, lights, room: () => {}, home });
    assert.ok(tiles.every(({ size }) => size === 1), `${name} ${t}`);
  }
});

test('自動和了とツモ切りは、あがれる牌を捨てない。決めないことは、人に聞く', () => {
  const turn = { tsumo: false, riichi: [], ankan: [], kakan: [], north: [], nine: false, discards: [0, 4, 8] };
  const call = { tile: 4, from: 1, ron: false, pon: [], chi: [], kan: false };
  const off = { win: false, toss: false, quiet: false };
  assert.equal(turnBy(off, turn, 8), null);
  assert.deepEqual(turnBy({ ...off, toss: true }, turn, 8), { type: 'discard', tile: 8 });
  assert.equal(turnBy({ ...off, toss: true }, turn, null), null, '鳴いたあとは、引いた牌がない');
  assert.equal(turnBy({ ...off, toss: true }, { ...turn, tsumo: true }, 8), null);
  assert.deepEqual(turnBy({ ...off, win: true, toss: true }, { ...turn, tsumo: true }, 8), { type: 'tsumo' });
  assert.equal(turnBy({ ...off, win: true }, turn, 8), null);
  assert.equal(callBy({ ...off, win: true }, call), null);
  assert.deepEqual(callBy({ ...off, win: true, quiet: true }, { ...call, ron: true }), { type: 'ron' });
  assert.equal(callBy({ ...off, quiet: true }, { ...call, ron: true }), null);
  assert.deepEqual(callBy({ ...off, quiet: true }, call), { type: 'pass' });
});

test('くわしい成績: 結果から自分の分を数えて、前の成績はそのまま引き継ぐ', async () => {
  let tally = blank();
  const seen = { hands: 0, wins: 0, losses: 0 };
  for (let i = 0; i < 6; i++) {
    const game: Game = new Game([robot, robot, robot, robot], (event) => {
      if (event.type !== 'result') return;
      const { winners, from } = event.result;
      tally = count(tally, game, event.result);
      seen.hands++;
      if (winners.some(({ player }) => player === 0)) seen.wins++;
      if (winners.length && from === 0) seen.losses++;
    }, random);
    await game.play();
  }
  assert.deepEqual({ hands: tally.hands, wins: tally.wins, losses: tally.losses }, seen);
  assert.ok(seen.wins && seen.losses && tally.gain >= tally.wins * 1000 && tally.loss >= tally.losses * 1000, JSON.stringify(tally));
  assert.ok(!Object.keys(tally.yaku).some((name) => /ドラ|風|^役牌./.test(name)), Object.keys(tally.yaku).join());

  // 前の形の成績と、集計だけが壊れた成績も、対局としては残る
  const old = { place: 2, score: 28000, winds: 1 };
  const games = readRecord(JSON.stringify([old, { ...old, place: 1, tally }, { ...old, tally: { ...tally, wins: -1 } }]));
  assert.deepEqual(games, [old, { ...old, place: 1, tally }, old]);
  const now = detail(games, 4);
  assert.deepEqual(now.places, ['33.3%', '66.7%', '0.0%', '0.0%']);
  assert.deepEqual(now.facts.slice(0, 3), [['最高', '28,000'], ['局数', String(seen.hands)], ['和了率', `${(seen.wins / seen.hands * 100).toFixed(1)}%`]]);
  assert.deepEqual(detail([old as never], 3), { places: ['0.0%', '100.0%', '0.0%'], facts: [['最高', '28,000']], yaku: [] });
});

test('くわしい成績: ダブロンの放銃は合計で、途中流局は局だけを数える', () => {
  const game = new Game([robot, robot, robot, robot]);
  game.players = [0, 1, 2, 3].map(() => ({ hand: [], drawn: null, melds: [], river: [], norths: [], riichi: 1, ippatsu: false, missed: false }));
  const win = { tile: 0, hand: [], melds: [], points: 3900, score: { yaku: [], han: 3, fu: 40, yakuman: 0, basic: 1280, title: '' } };
  const result = { title: 'ロン', winners: [{ ...win, player: 1 }, { ...win, player: 2 }], from: 0, tenpai: [], deltas: [-7800, 3900, 3900, 0], flows: [], again: false, aborted: false };
  const one = count(blank(), game, result);
  assert.deepEqual(one, { ...blank(), hands: 1, losses: 1, riichi: 1, loss: 7800 });
  assert.deepEqual(count(one, game, { ...result, title: '三家和', winners: [], from: null, deltas: [0, 0, 0, 0] }), { ...one, hands: 2, riichi: 2 });
});

test('ルール: 赤、喰いタン、一発と裏ドラを外すと、その分だけ付かない', () => {
  const off = (name: keyof Rules): Partial<Win> => ({ rules: { ...STANDARD, [name]: false } });
  const hand = ['234m340p22456678s', '8s', { riichi: 1, ippatsu: true, under: parse('3m') }] as const;
  is(score(...hand), '立直 一発 断幺九 平和 赤ドラ 裏ドラ', '6 30');
  is(score(hand[0], hand[1], { ...hand[2], ...off('reds') }), '立直 一発 断幺九 平和 裏ドラ', '5 30');
  is(score(hand[0], hand[1], { ...hand[2], ...off('lucky') }), '立直 断幺九 平和 赤ドラ', '4 30');
  is(score(hand[0], hand[1], { ...hand[2], ...off('tanyao') }), '立直 一発 断幺九 平和 赤ドラ 裏ドラ', '6 30');
  const open = { melds: [meld('chi', '678s')] };
  is(score('234m345p567s22p', '2p', open), '断幺九', '1 30');
  assert.equal(score('234m345p567s22p', '2p', { ...open, ...off('tanyao') }), null, '鳴いたら、断幺九は付かない');
  assert.ok(score('234m345p567s22p', '2p', { melds: [meld('ankan', '6666s')], ...off('tanyao') }), '暗槓は、鳴いたことにならない');
  assert.deepEqual([faceOf(16, STANDARD), faceOf(16, { ...STANDARD, reds: false }), faceOf(18, { ...STANDARD, reds: false })], [16, 17, 18]);
});

test('ルール: 飛びなしなら、点が 0 を下回っても続く', () => {
  const over = (bust: boolean) => { const game = new Game([robot, robot, robot, robot], undefined, undefined, 1, 0, { ...STANDARD, bust }); game.settle({ title: 'ロン', winners: [], from: 1, tenpai: [], deltas: [26000, -26000, 0, 0], flows: [], again: false, aborted: false }); return game.over; };
  assert.deepEqual([over(true), over(false)], [true, false]);
});

test('ルール: 外からのものは、知らない項目や値があれば受け取らない', () => {
  assert.deepEqual(readRules(undefined), STANDARD);
  assert.deepEqual(readRules({ bust: false }), { ...STANDARD, bust: false });
  assert.deepEqual(readRules(JSON.parse(JSON.stringify(STANDARD))), STANDARD);
  for (const bad of [null, 1, 'x', [], { bust: 0 }, { ura: true }, { toString: true }]) assert.equal(readRules(bad), null, JSON.stringify(bad));
});

test('ルール: 全部外しても、軽い AI どうしで最後まで打てて、外したものは出てこない', async () => {
  const none: Rules = { reds: false, tanyao: false, lucky: false, bust: false };
  for (const seats of [4, 3]) for (let i = 0; i < 8; i++) {
    const game: Game = new Game(Array.from({ length: seats }, () => robot), (event) => {
      for (const seat of game.players.keys()) for (const one of translate(game, event, seat)) assert.ok(!/5[mps]r/.test(JSON.stringify(one)), 'Miai にも、赤は見せない');
      if (event.type === 'result') for (const { score, melds } of event.result.winners) for (const { name } of score.yaku) {
        assert.ok(!['赤ドラ', '一発', '裏ドラ'].includes(name), name);
        if (name === '断幺九') assert.ok(melds.every(({ type }) => type === 'ankan'));
      }
    }, random, 1, 0, none);
    await game.play();
    assert.ok(game.round >= seats - 1, '途中では終わらない');
  }
});

test('役の一覧: 点の計算に出てくる役が全部あって、見本の牌に、その役が、書いてある翻で付く', () => {
  const pages = BOOK.flatMap((part) => part.pages);
  const source = readFileSync(new URL('score.ts', import.meta.url), 'utf8');
  const names = new Set([...source.matchAll(/add\((?:great|big|lucky|yaku), .*?, '([^']+)', /g)].map(([, name]) => name!));
  for (const name of ['七対子', '国士無双', '数え役満', '役牌']) { assert.ok(source.includes(name)); names.add(name); }
  assert.ok(names.size > 35);
  assert.deepEqual(pages.map(({ name }) => name).sort(), [...names].sort());
  // 役になるところだけを見せているものは、残りを足して、あがりの形にする
  const rest: Record<string, string> = { 役牌: '234m567p345s88s', 一盃口: '567p678s99s', 三色同順: '789s55p', 一気通貫: '234s55m', 三暗刻: '345m99s', 三色同刻: '123p99s', 三槓子: '567p99s', 小三元: '234m678p', 二盃口: '99s', 大三元: '234m99p', 小四喜: '234m', 大四喜: '99p' };
  for (const { name, han: [closed, open], tiles } of pages) {
    if (!tiles) continue;
    const all = parse(`${tiles} ${rest[name] ?? ''}`);
    const kans = tiles.split(' ').filter((group) => /^(.)\1{3}.$/.test(group)).length;
    const hand = all.slice(kans * 4);
    if (name === '四槓子') hand.push(...parse('99s'));
    const melds = Array.from({ length: kans }, (_, i): Meld => ({ type: 'ankan', tiles: all.slice(i * 4, i * 4 + 4) }));
    const has = (more: Partial<Win>) => { const last = name === '三暗刻' || name === '四暗刻'; const found = evaluate({ hand, melds, tile: hand.at(last ? -1 : 0)!, tsumo: name === '四暗刻', round: 0, seat: 1, ...more }); return found?.yaku.find((one) => one.name.startsWith(name))?.han ?? 0; };
    assert.equal(has({}) * (closed > 12 ? 13 : 1), closed, name);
    // 最初の 3 枚を鳴いたことにする。平和のように鳴けない形でなければ、面子になっている
    if (kans || name === '国士無双' || name === '七対子' || name === '九蓮宝燈') continue;
    const first = /^(.)\1/.test(tiles) && name !== '一盃口' && name !== '二盃口' ? 'pon' : 'chi';
    const meld = first === 'pon' || !/盃口/.test(name) ? hand.slice(0, 3) : [hand[0]!, hand[2]!, hand[4]!];
    // 暗刻の数で決まるものは、残りの組を鳴く
    const use = name === '三暗刻' ? hand.slice(9, 12) : meld;
    const left = hand.filter((tile) => !use.includes(tile));
    assert.equal(has({ hand: left, tile: left.at(-1)!, melds: [{ type: name === '三暗刻' ? 'chi' : first, tiles: use, called: use[0]!, from: 0 }] }) * (open > 12 ? 13 : 1), open, `${name}（鳴き）`);
  }
  const plain = bookFor({ ...STANDARD, tanyao: false, lucky: false }).flatMap((part) => part.pages);
  assert.ok(!plain.some(({ name }) => name === '一発'));
  assert.deepEqual(plain.find(({ name }) => name === '断幺九')!.han, [1, 0]);
});
