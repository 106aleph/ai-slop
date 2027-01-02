// 1 回の対局を、この画面で進める。Miai を呼んで、卓を動かし、記録をしまって、終局まで。
import { robot } from './ai.ts';
import { gather, picked, rivals, rules, seats } from './choices.ts';
import { desk, doras, fever, PLACES, table } from './desk.ts';
import { type Brain, Game, type Mark } from './game.ts';
import { archive, archived, clear, fresh, type Match, pause, paused } from './kifu.ts';
import { human, party, patient, status } from './me.ts';
import { Miai } from './miai/client.ts';
import { Player } from './miai/mjai.ts';
import { $, on } from './page.ts';
import { blank, count, keep, readTally } from './record.ts';
import { ask, rank } from './result.ts';
import type { Rules } from './rules.ts';
import { evaluate, payments } from './score.ts';
import { catchUp, mind, tell } from './tell.ts';
import type { Seats } from './tiles.ts';
import { loud, song } from './voice.ts';
import { sampleOf, togetherOf } from './yakuman.ts';

/** この対局で使う Miai */
let engine: Miai | null = null;
/** この対局の、自分の集計 */
let tally = blank();
/** 読み込んだ Miai。3 人用と 4 人用は、別の重み */
export const minds: Partial<Record<Seats, Miai>> = {};

/** #番号 を付けて開くと、いつも同じ山になって、いつも自分が起家になる。番号がなければ 0 */
function numbered(): number {
  const seed = Number(location.hash.slice(1));
  return Number.isInteger(seed) && seed > 0 ? seed : 0;
}
export function dice(): () => number {
  const seed = numbered();
  if (!seed) return Math.random;
  let n = seed | 0 || 1;
  return () => { n ^= n << 13; n ^= n >>> 17; n ^= n << 5; return (n >>> 0) / 2 ** 32; };
}

/** #大三元 や #ダブロン、#三家和 のように、役満などの名前を付けて開くと、打つ前に、その演出を見せる。本物は、めったに見られないため */
async function rehearse() {
  let yaku = '';
  try { yaku = decodeURIComponent(location.hash.slice(1)); } catch { /* 名前ではない */ }
  if (yaku === '三家和') { fever.on = true; await fever.nothing(yaku, { players: [0, 2, 3], tile: 53 }); return; }
  const one = sampleOf(yaku);
  const wins = one ? [one] : togetherOf(yaku);
  if (!wins) return;
  const { tsumo } = wins[0]!;
  const winners = wins.flatMap((win) => {
    const score = evaluate(win);
    if (!score) return [];
    const pay = payments(score.basic, win.seat === 0, tsumo);
    const points = tsumo ? (win.seat ? pay.dealer + pay.others * 2 : pay.others * 3) : pay.ron;
    return [{ player: win.seat, tile: win.tile, hand: win.hand.filter((tile) => tile !== win.tile), melds: win.melds, score, points }];
  });
  fever.on = true;
  await fever.win({ title: tsumo ? 'ツモ' : 'ロン', winners, from: tsumo ? null : 1, tenpai: [false, false, false, false], deltas: [0, 0, 0, 0], flows: [], again: false, aborted: false });
  fever.rest();
  song(null);
}

/** 1 回の対局。卓は、この画面が進める */
export async function match(random: () => number, saved: Match | null = null) {
  if (!desk.room) desk.names = PLACES[seats()];
  const winds = document.querySelector<HTMLInputElement>('input[name=winds]:checked')?.value === '2' ? 2 : 1;
  desk.helped = on('auto') || Boolean(saved?.helped);
  tally = readTally(saved?.extra) ?? blank();
  const who = rivals();
  desk.own = who[0]!;
  if (engine) {
    await engine.start(winds === 1, who.map((one) => one === 'robot' ? 'B' : one));
    desk.miai = new Player(engine.feed, (seat) => who[seat] !== 'robot' && (seat > 0 || on('auto') || on('advice')));
  } else desk.miai = null;
  const others = who.slice(1).map((one) => one === 'robot' ? robot : desk.miai ?? robot);
  const house = saved?.rules ?? rules();
  // 起家は、対局のたびに抽選する。打ちかけなら、前に決まったまま
  const spin = saved?.spin ?? (numbered() ? 0 : Math.floor(random() * seats()));
  const old = desk.room || saved ? null : paused();
  if (old) archive(old);
  const log: Match = saved ?? fresh({ seats: seats(), winds, rules: house, spin, who, ...(desk.room ? { names: [...desk.room.names] } : {}), helped: desk.helped, auto: on('auto') });
  await run(others, random, winds, house, spin, log);
}
/** 離れているあいだに、ほかの人が卓を引き継いだ。この画面の対局は、そこでやめる */
export const OUSTED = new Error('卓を引き継がれた');
/** いま進めている対局の番号。引き継がれると、変わる */
export let stint = 0;
export const oust = () => { stint++; };
/** 卓を動かす。mark があれば、ほかの人が進めていた局の、始まりから */
export async function run(others: Brain[], random: () => number, winds: 1 | 2, house: Rules, spin: number, log: Match, mark: Mark | null = null) {
  const [friends, mine] = [desk.room, stint];
  // 友だちとの対局は、残った人が続きを引き継ぐので、打ちかけの棚にはしまわない
  const store = () => { if (!friends) pause(log); };
  const me = friends ? patient : human;
  /** 打ちかけの続きなら、前に見たところまで早送りしてから、卓を見せる */
  let hidden = false;
  const reveal = () => {
    if (!hidden) return;
    hidden = false;
    table.show(now, null, true);
    doras(now);
    catchUp(now);
    status();
  };
  const now = desk.game = new Game([{ turn: (...all) => { reveal(); return me.turn(...all); }, call: (...all) => { reveal(); return me.call(...all); } }, ...others.map((one) => friends ? friends.brain(one) : one)], async (event) => {
    if (mine !== stint) throw OUSTED;
    friends?.tell(now, event);
    if (now.following) { hidden = true; desk.miai?.note(now, event); mind(event); return; }
    reveal();
    if (event.type === 'result') {
      log.extra = tally = count(tally, now, event.result);
      log.hands[log.hands.length - 1] = { ...now.tape!, deltas: event.result.deltas };
      log.next = now.mark!;
      store();
    }
    await tell(event);
    if (mine !== stint) throw OUSTED;
  }, random, winds, spin, house);
  const last = log.hands.at(-1);
  if (mark) now.resume(mark); else if (log.next) now.resume(log.next); else if (last) now.follow(last);
  now.onTape = () => {
    if (now.following) return;
    const open = log.hands.length > 0 && !log.hands.at(-1)!.deltas;
    log.hands[log.hands.length - Number(open)] = now.tape!;
    delete log.next;
    Object.assign(log, { helped: desk.helped, auto: on('auto') });
    store();
  };
  party();
  $('pause').hidden = Boolean(friends);
  await now.play();
  $('pause').hidden = true;
  archive(log);
  if (!friends) clear();
  await finale(now, winds);
}
/** 終局 */
export async function finale(game: Game, winds: 1 | 2) {
  const place = game.ranking().indexOf(0) + 1;
  $('title').className = 'hush';
  $('title').textContent = '終局';
  // 成績に残すのは、自分 1 人で AI と打ったときだけ。見せるのは、始まりの画面
  if (!desk.helped && !desk.room) { keep({ place, score: game.scores[0]!, winds, ...(game.seats === 3 ? { seats: 3 } : {}), tally }); gather(); }
  $('detail').replaceChildren();
  rank(game.scores, null, game);
  if (on('sound')) { song(6); loud()?.fx('終局', 0.5, undefined, { way: place === game.seats ? 3 : place - 1 }); }
  $('look').hidden = Boolean(desk.room) || !archived().length;
  await ask(desk.room ? '卓に戻る' : 'もう一度');
  $('look').hidden = true;
}
/** 始まりの画面を閉じてから、ずっと */
export async function play(saved: Match | null = null) {
  const random = dice();
  if (!saved) await rehearse();
  for (await match(random, saved); ;) await match(random);
}

const STARTS = ['resume', 'begin', 'watch', 'friends', 'open'];
/** 1 人でも Miai がいたら、読み込む。友だちと打つときは、自分の席は、選んであるときだけ数える。だめなら、軽い AI で始める */
export async function invite() {
  engine = minds[seats()] ?? null;
  if (engine || rivals().slice(desk.room && !picked ? 1 : 0).every((one) => one === 'robot')) return;
  const bar = $<HTMLProgressElement>('loading');
  bar.hidden = false;
  for (const id of STARTS) $<HTMLButtonElement>(id).disabled = true;
  try { engine = minds[seats()] = await Miai.load(seats(), (part) => { bar.value = part * 0.95; }); } catch (error) {
    console.warn(error);
    $('trouble').hidden = false;
    $('trouble').textContent = 'Miai を読めないので、軽い AI が打ちます';
    await new Promise((done) => setTimeout(done, 1800));
  }
  bar.hidden = true;
  for (const id of STARTS) $<HTMLButtonElement>(id).disabled = false;
}
