import { bookFor } from './book.ts';
import { respond, robot, think, visible } from './ai.ts';
import { shiny, small as draw } from './art.ts';
import { Fever, tierOf } from './fever.ts';
import { Glare } from './glare.ts';
import { Miai } from './miai/client.ts';
import type { Bot } from './miai/engine.ts';
import { Player, unpai } from './miai/mjai.ts';
import { Game, type Brain, type Call, type CallOptions, type Happening, type Mark, type Result, type Turn, type TurnOptions } from './game.ts';
import { callBy, turnBy } from './habits.ts';
import { archive, archived, clear, pause, paused, readHand, turned, type Match } from './kifu.ts';
import { blank, count, detail, forget, keep, load, only, readTally, summary } from './record.ts';
import { faceOf, miaiKnows, readRules, STANDARD, type Rules } from './rules.ts';
import { shanten, waits } from './shanten.ts';
import Kiln from './kiln.worker.ts?worker&inline';
import { Sound } from './sound.ts';
import { Table } from './table.ts';
import { evaluate, finals, payments, rankOf } from './score.ts';
import { countKinds, doraOf, isRed, kindOf, lay, nameOf, parse, tileName as nameTile, WINDS, type Meld, type Seats } from './tiles.ts';
import { sampleOf, togetherOf } from './yakuman.ts';
import { Viewer } from './viewer.ts';
import { nameFor, Room, type Item, type News } from './online/room.ts';
import { anyWord, SHORTEST, tidy, whoami } from './online/secret.ts';
import { Mirror } from './online/view.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PLACES = { 3: ['あなた', '下家', '上家'], 4: ['あなた', '下家', '対面', '上家'] } as const;
/** 席の呼び名。始めるときに、人数に合わせて決める。遠隔対戦で人がいる席は、その人の名前になる */
let NAMES: readonly string[] = PLACES[4];
/** 何人で打つか */
const seats = (): Seats => document.querySelector<HTMLInputElement>('input[name=seats]:checked')!.value === '3' ? 3 : 4;
/** 選んだルール */
const switches = [...document.querySelectorAll<HTMLInputElement>('input[name=rules]')];
const rules = (): Rules => readRules(Object.fromEntries(switches.map(({ value, checked }) => [value, checked])))!;
/** 3D が使えなければ、そう言って、始められないようにする */
const canDraw = (() => { try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; } })();
if (!canDraw) {
  $('start').querySelector('h2')!.textContent = '卓を出せませんでした';
  const why = document.createElement('p');
  why.textContent = 'このブラウザーでは 3D の絵が使えません。ほかのブラウザーで開いてください。';
  $('start').querySelector('div')!.replaceChildren($('start').querySelector('h2')!, why);
}
const table = canDraw ? new Table($('table'), matchMedia('(prefers-reduced-motion: reduce)').matches) : null!;
if (canDraw && !matchMedia('(prefers-reduced-motion: reduce)').matches) table.glare = new Glare($('stage'));
let game: Game | null = null;
/** 牌の絵と名前。赤なしの卓では、赤い 5 も、ただの 5 に見せる */
const face = (tile: number) => faceOf(tile, game?.rules ?? STANDARD);
const small = (tile: number, side = false) => draw(table.art, face(tile), side);
const tileName = (tile: number) => nameTile(face(tile));
/** 遠隔対戦の部屋。1 人で打っているときは null */
let room: Room | null = null;
/** 遠くの卓から届いて、まだ見せていないものの数。たまったら、急いで追いつく */
let behind = 0;
let turn: { options: TurnOptions; answer: (turn: Turn) => void; riichi: boolean; /** 助言。まだ考えているあいだは null */ tip: Turn | null } | null = null;
/** Miai が打つなら、その人。軽い AI なら null */
let miai: Player | null = null;
let engine: Miai | null = null;
/** 読み込んだ Miai。3 人用と 4 人用は、別の重み */
const minds: Partial<Record<Seats, Miai>> = {};
type Style = Bot | 'robot';
/** この対局で、自分の席の全自動と助言をする AI */
let own: Style = 'B';
const brain = (): Brain => own === 'robot' ? robot : miai ?? robot;
const chosen = (side: number) => document.querySelector<HTMLInputElement>(`input[name=rival${side}]:checked`)!.value as Style;
/** 席ごとの AI。Miai なら打ち方、軽い AI なら robot。0 番は自分の席 */
const rivals = (): Style[] => [chosen(0), ...(seats() === 3 ? [1, 3] : [1, 2, 3]).map((side, i) => room?.names[i + 1] ? 'robot' : chosen(side))];
/** 自分の席の AI を、自分で選んだか */
let picked = false;

const on = (id: string) => $(id).getAttribute('aria-pressed') === 'true';
/** 助言。勧める牌を光らせて、切るほかにすることがあれば、そのボタンも光らせる。言葉は、読み上げのためだけに残す */
const WORDS = { tsumo: 'ツモ', ron: 'ロン', ankan: 'カン', kakan: 'カン', kan: 'カン', north: '北抜き', nine: '九種九牌', pass: '見送る', pon: 'ポン', chi: 'チー', discard: '切る' } as const;
function point(want: Turn | Call) {
  const word = want.type === 'discard' ? (want.riichi ? '立直' : '') : WORDS[want.type];
  table.tip = want.type === 'discard' ? want.tile : -1;
  const buttons = [...$('actions').querySelectorAll('button')];
  const use = 'use' in want ? want.use.map(tileName).join(' ') : '';
  const right = buttons.find((one) => one.textContent === word && (!use || !one.hasAttribute('aria-label') || one.getAttribute('aria-label') === `${word} ${use}`));
  for (const one of buttons) one.classList.toggle('tip', one === right);
  note(`助言: ${want.type === 'discard' ? `${tileName(want.tile)}を切${want.riichi ? 'って立直' : 'る'}` : word}`);
  if (game) table.show(game);
}
/** 全自動。自分の席も AI が打って、結果も勝手に進む。答えを待っているものがあれば、代わりに答える */
let skip: () => void = () => {};
/** この対局で、1 度でも全自動にしたか */
let helped = false;
/** この対局の、自分の集計 */
let tally = blank();
$('auto').onclick = () => {
  $('auto').setAttribute('aria-pressed', String(!on('auto')));
  if (!on('auto')) lapsed = false;
  party();
  if (!on('auto')) { $('go').classList.remove('count'); return; }
  helped = true;
  skip();
};
for (const id of ['advice', 'guide', 'win', 'quiet', 'toss', 'fast', 'sound']) $(id).onclick = () => $(id).setAttribute('aria-pressed', String(!on(id)));
/** 勝手にすること。もう聞かれていることにも、入れたらすぐ効く */
const habits = () => ({ win: on('win'), toss: on('toss'), quiet: on('quiet') });
let urge: () => void = () => {};
for (const id of ['win', 'quiet', 'toss']) $(id).addEventListener('click', () => urge());
$('advice').addEventListener('click', () => tip());
$('guide').addEventListener('click', () => status());
/** 自分の番に、AI ならどうするか聞いておく */
function tip() {
  const mine = turn;
  if (!mine || !game) return;
  if (!on('advice')) { mine.tip = null; table.tip = -1; for (const one of $('actions').children) one.classList.remove('tip'); table.show(game); return; }
  if (mine.tip) { point(mine.tip); return; }
  void Promise.resolve(brain().turn(game, 0, mine.options)).then((want) => { if (turn !== mine || !on('advice')) return; mine.tip = want; point(want); });
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, on('fast') || behind > 6 ? ms * 0.2 : ms));

let speaker: Sound | null = null;
/** 今、鳴らせる効果音。止まっているあいだの分は、たまって一度に鳴らないように、捨てる */
const loud = () => on('sound') && speaker && (speaker.box.state === 'running' || speaker.box.currentTime === 0) ? speaker : null;
const clack = (strength = 1) => { loud()?.clack(strength); };
// 音を切ったら、鳴っている曲も止める
$('sound').addEventListener('click', () => { if (!on('sound')) { speaker?.groove(0); speaker?.song(null); } });

/** 派手な演出。「演出」を切るまで、いつも出る */
const fever = canDraw ? new Fever({
  host: $('stage'), front: (seat) => table.front(seat), face, perform: (name, play) => table.perform(name, play), moment: (name, cue) => table.moment(name, cue), hush: () => table.hush(), flash: (power, late) => table.glare?.flash(power, late), speed: () => on('fast') ? 5 : 1,
  still: matchMedia('(prefers-reduced-motion: reduce)').matches, sound: loud, wait: (ms) => wait(ms), live: () => on('show'),
}) : null!;
/** ボタンに合わせる。全自動では使わないボタンは、しまっておく */
function party() {
  fever.on = Boolean(game) && on('show');
  permit();
  $('habits').hidden = !game || on('auto');
}
/** 考えすぎて、全自動に切り替わったところ。止めてある部屋でも、自分で打つのに戻れるよう、ボタンを残す */
let lapsed = false;
/** 全自動と助言。友だちと打つときは、卓を動かす人が許したときだけ使える */
function permit() {
  const barred = Boolean(room && !room.ai);
  if (barred && on('auto') && !lapsed) { $('auto').setAttribute('aria-pressed', 'false'); $('go').classList.remove('count'); }
  if (barred && on('advice')) { $('advice').setAttribute('aria-pressed', 'false'); tip(); }
  $('auto').hidden = barred && !on('auto');
  $('advice').hidden = on('auto') || barred;
}
$('show').onclick = () => { $('show').setAttribute('aria-pressed', String(!on('show'))); party(); };

const note = (text: string) => { $('note').textContent = text; };
/** 待ちを、牌の絵と残りの枚数で出す。待っていなければ、しまう */
function showWaits(hand: number[]) {
  const me = game!.players[0]!;
  const mine = waits(countKinds(hand), me.melds.length);
  const seen = visible(game!, 0);
  const gone = mine.length > 0 && ((me.missed && !turn) || [...me.river.map(({ tile }) => tile), ...game!.held(0).filter((tile) => !hand.includes(tile))].some((tile) => mine.includes(kindOf(tile))));
  $('waits').hidden = !mine.length && !on('guide');
  $('waits').className = gone ? 'gone' : '';
  $('waits').replaceChildren(...mine.map((kind) => { const one = document.createElement('span'); const left = document.createElement('b'); left.textContent = String(4 - seen[kind]!); one.append(small(kind * 4 + 1), left); return one; }));
  if (gone) { const stamp = document.createElement('i'); stamp.textContent = 'フリテン'; $('waits').append(stamp); }
  if (on('guide')) {
    const far = shanten(countKinds(hand), me.melds.length);
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = '役';
    open.setAttribute('aria-label', '役の一覧');
    open.onclick = () => read(open);
    if (far > 0) $('waits').append(text('b', '', `聴牌まで ${far}`));
    $('waits').append(open);
  }
  if (mine.length) note(`待ち ${mine.map((kind) => `${nameOf(kind)} ${4 - seen[kind]!} 枚`).join('、')}${gone ? '　フリテン' : ''}`);
}
/** 役の一覧を開く。閉じたら、押したところへ戻る */
function read(from: HTMLElement) {
  $('pages').replaceChildren(...bookFor(game?.rules ?? rules()).map(({ title, pages }) => {
    const part = document.createElement('section');
    const list = document.createElement('dl');
    list.append(...pages.map(({ name, han: [closed, open], tiles, note }) => {
      const one = document.createElement('div');
      one.append(text('dt', '', name), text('dd', 'han', !open ? '鳴けない' : open < closed ? `鳴くと ${open}` : ''));
      if (tiles) {
        // 同じ牌の番号は、組をまたいで数える
        const all = parse(tiles);
        let at = 0;
        const row = text('dd', 'tiles', '');
        row.setAttribute('role', 'img');
        row.setAttribute('aria-label', all.map(tileName).join(' '));
        row.append(...tiles.split(' ').flatMap((group, i) => { const own = all.slice(at, at += group.length - 1).map((tile) => small(tile)); return i ? [text('span', 'gap', ''), ...own] : own; }));
        one.append(row);
      }
      if (note) one.append(text('dd', 'notes', note));
      return one;
    }));
    part.append(text('h3', '', title), list);
    return part;
  }));
  $('book').hidden = false;
  $('book').scrollTop = 0;
  $('shut').focus({ preventScroll: true });
  $('shut').onclick = () => { $('book').hidden = true; (from.isConnected ? from : $('guide')).focus(); };
}
$('book').onkeydown = ({ key }) => { if (key === 'Escape') $('shut').click(); };
function say(seat: number, word: string) {
  const one = document.createElement('b');
  one.textContent = word;
  const { x, y } = table.front(seat);
  one.style.left = `${Math.min($('stage').clientWidth - 90, Math.max(90, x))}px`;
  one.style.top = `${y}px`;
  $('says').append(one);
  setTimeout(() => one.remove(), on('fast') ? 500 : 1100);
}

/** 手牌の上に、見えないボタンを重ねる。指でもキーボードでも読み上げでも、同じように切れる */
if (canDraw) table.onMove = () => {
  const host = $('hand');
  const held = game?.held(0) ?? [];
  const focus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.place : undefined;
  while (host.children.length > held.length) host.lastChild!.remove();
  while (host.children.length < held.length) { const button = document.createElement('button'); button.type = 'button'; host.append(button); }
  const floor = $('stage').clientHeight;
  let low = floor;
  for (const [i, { tile, x, y, width, height }] of table.spots.entries()) {
    const button = host.children[i] as HTMLButtonElement | undefined;
    if (!button) continue;
    Object.assign(button.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
    low = Math.min(low, y);
    button.dataset.tile = String(tile);
    button.dataset.place = String(i);
    button.setAttribute('aria-label', `${tileName(tile)}${tile === game?.players[0]!.drawn ? '（ツモ）' : ''}`);
    button.disabled = !turn || !(turn.riichi ? turn.options.riichi : turn.options.discards).includes(tile);
    button.onpointerenter = ({ pointerType }) => { if (pointerType === 'mouse') lift(tile); };
    button.onpointerleave = ({ pointerType }) => { if (pointerType === 'mouse') lift(-1); };
    button.onfocus = () => { if (button.matches(':focus-visible')) lift(tile); };
    button.onclick = (event) => {
      // 指では、1 回目で選んで、2 回目で切る
      if ((event as PointerEvent).pointerType === 'touch' && table.lifted !== tile) { lift(tile); return; }
      throwTile(tile);
    };
  }
  if (focus !== undefined) (host.children[Math.min(Number(focus), held.length - 1)] as HTMLElement | undefined)?.focus();
  $('actions').style.bottom = `${floor - low + 14}px`;
  $('reel').style.setProperty('--low', `${floor - low + 8}px`);
  $('waits').style.bottom = $('clock').style.bottom = `${floor - low + 14}px`;
  placeTags();
};
function lift(tile: number) {
  if (table.lifted === tile || !game) return;
  table.lifted = turn && tile >= 0 && (turn.riichi ? turn.options.riichi : turn.options.discards).includes(tile) ? tile : -1;
  table.hovered = tile;
  table.show(game);
  status();
}
function status() {
  if (!game?.players.length) return;
  const held = game.held(0);
  // 自分の番は、切ろうとしている牌を除いた形で見る
  showWaits(turn && table.lifted >= 0 ? held.filter((tile) => tile !== table.lifted) : game.players[0]!.hand);
}

function throwTile(tile: number) {
  if (!turn || !(turn.riichi ? turn.options.riichi : turn.options.discards).includes(tile)) return;
  finish({ type: 'discard', tile, riichi: turn.riichi });
}
function finish(answer: Turn) {
  const now = turn!;
  turn = null;
  table.lifted = table.hovered = table.tip = -1;
  table.dimmed.clear();
  $('actions').replaceChildren();
  note('');
  now.answer(answer);
}

function action(label: string, go: (button: HTMLButtonElement) => void, tiles: number[] = [], hot = true) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (hot) button.className = 'hot';
  if (tiles.length) { button.append(...tiles.map((tile) => small(tile))); button.setAttribute('aria-label', `${label} ${tiles.map(tileName).join(' ')}`); }
  button.onclick = () => go(button);
  $('actions').append(button);
}

const human: Brain = {
  async turn(game, me, options): Promise<Turn> {
    if (on('auto')) return brain().turn(game, me, options);
    const { riichi, drawn } = game.players[0]!;
    // 立直のあとは、することがなければ勝手に切る
    if (riichi && !options.tsumo && !options.ankan.length && !options.north.length) { await wait(450); return { type: 'discard', tile: drawn! }; }
    const soon = turnBy(habits(), options, drawn);
    if (fever.on && (options.tsumo || (options.riichi.length && !soon))) fever.chance(options.tsumo, drawn ?? -1);
    // 何を引いたか、見えるくらいは待つ
    if (soon) { await wait(options.tsumo ? 900 : 300); return soon; }
    return new Promise((answer) => {
      turn = { options, answer, riichi: false, tip: null };
      const mine = turn;
      skip = () => { void Promise.resolve(brain().turn(game, me, options)).then((want) => { if (turn === mine) finish(want); }); };
      urge = () => { const want = turn === mine && turnBy(habits(), options, drawn); if (want) finish(want); };
      if (options.tsumo) action('ツモ', () => finish({ type: 'tsumo' }));
      if (options.riichi.length) action('立直', (button) => {
        turn!.riichi = !turn!.riichi;
        button.setAttribute('aria-pressed', String(turn!.riichi));
        table.dimmed = new Set(turn!.riichi ? game.held(0).filter((tile) => !options.riichi.includes(tile)) : []);
        table.show(game);
        status();
      });
      for (const kind of options.ankan) action('カン', () => finish({ type: 'ankan', kind }), [kind * 4 + 1]);
      for (const tile of options.kakan) action('カン', () => finish({ type: 'kakan', tile }), [tile]);
      for (const tile of options.north) action('北抜き', () => finish({ type: 'north', tile }));
      if (options.nine) action('九種九牌', () => finish({ type: 'nine' }), [], false);
      // 喰い替えになる牌は、切れないので暗くする
      table.dimmed = new Set(riichi ? [] : game.held(0).filter((tile) => !options.discards.includes(tile)));
      table.show(game);
      status();
      tip();
    });
  },
  call(game, me, options: CallOptions): Call | Promise<Call> {
    if (on('auto')) return brain().call(game, me, options);
    const soon = callBy(habits(), options);
    if (soon?.type === 'pass') return soon;
    if (fever.on && options.ron) fever.chance(true, last.tile);
    if (soon) return wait(900).then(() => soon);
    return new Promise((answer) => {
      let over = false;
      const done = (call: Call) => { if (over) return; over = true; $('actions').replaceChildren(); note(''); table.hovered = table.tip = -1; skip = () => {}; answer(call); };
      skip = () => { void Promise.resolve(brain().call(game, me, options)).then(done); };
      urge = () => { const want = callBy(habits(), options); if (want) done(want); };
      table.hovered = options.tile;
      table.show(game);
      note(`${NAMES[options.from]}が切った ${tileName(options.tile)}`);
      if (on('advice')) void Promise.resolve(brain().call(game, 0, options)).then((want) => { if (!over) point(want); });
      if (options.ron) action('ロン', () => done({ type: 'ron' }));
      if (options.kan) action('カン', () => done({ type: 'kan' }));
      // 取り方が 1 つなら、牌は見せない
      for (const use of options.pon) action('ポン', () => done({ type: 'pon', use }), options.pon.length > 1 ? use : []);
      for (const use of options.chi) action('チー', () => done({ type: 'chi', use }), options.chi.length > 1 ? use : []);
      action('見送る', () => done({ type: 'pass' }), [], false);
    });
  },
};

function doras(game: Game) {
  const label = document.createElement('span');
  label.textContent = 'ドラ';
  const kinds = game.indicators.map((tile) => doraOf(kindOf(tile), game.seats));
  $('doras').replaceChildren(label, ...kinds.map((kind) => shiny(small(kind * 4 + 1))));
  $('doras').setAttribute('role', 'img');
  $('doras').setAttribute('aria-label', `ドラ ${kinds.map(nameOf).join(' ')}`);
}

function meldTiles(meld: Meld, seat: number, seats: Seats): HTMLElement[] {
  const { type, called } = meld;
  const { row, added } = lay(meld, seat, seats);
  const gap = document.createElement('span');
  gap.className = 'gap';
  return [gap, ...row.flatMap((tile, i) => {
    const one = small(tile, tile === called);
    if (type === 'ankan' && (i === 0 || i === 3)) one.style.filter = 'sepia(1) saturate(4) brightness(.8)';
    return tile === called && added >= 0 ? [one, small(added, true)] : [one];
  })];
}
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString()}`;

/** 役の一覧の 1 行。「翻」は、合計のところに 1 回だけ書いて、あとは読み上げのためだけに残す */
const yakuRow = (name: string, han: number) => { const line = document.createElement('li'); line.append(name); if (han) { const right = text('span', '', String(han)); right.append(text('small', 'hush', ' 翻')); line.append(right); } return line; };
const text = (tag: string, className: string, body: string) => { const one = document.createElement(tag); one.className = className; one.textContent = body; return one; };
/**
 * 1 局の結果。字の大きさは 3 段だけで、いちばん大きいのは、1 つの画面に 1 つ。あがりなら点、対局の終わりなら自分の順位。
 * 流局は、開けた手がいちばん目立つ。全員の点は、流局と対局の終わりで、同じ並べ方にする。あがりでは、板を閉じたあとに卓の上で見せる
 */
function showResult(game: Game, result: Result): Promise<void> {
  const [first] = result.winners;
  const title = $('title');
  // あがりの見出しは、読み上げのためだけ。目で見る人には、名前と点の動きで分かる
  title.className = first ? 'hush' : 'head';
  title.textContent = first ? result.winners.map(({ player }) => NAMES[player]).join('と') + `の${result.title}${result.from === null ? '' : `（${NAMES[result.from]}から）`}` : result.title;
  $('result').className = `sheet ${result.winners.length > 1 ? 'many' : first ? 'one' : 'none'}`;
  // リーチ棒は、場からもらう
  const pot = result.deltas.reduce((sum, change) => sum + change, 0);
  $('detail').replaceChildren(...result.winners.map(({ player, hand, melds, tile, score, points, liable }, i) => {
    const box = document.createElement('div');
    box.className = 'win';
    const total = text('p', 'total', '');
    if (score.title) total.append(text('b', '', score.title));
    total.append(text('span', '', points.toLocaleString()));
    const notes = [score.yakuman ? '' : `${score.han} 翻 ${score.fu} 符`, liable === undefined ? '' : `包 ${NAMES[liable]}`, pot && !i ? `供託 ${pot.toLocaleString()}` : ''].filter(Boolean);
    const list = document.createElement('ul');
    list.className = score.yaku.length > 1 ? 'yaku two' : 'yaku';
    list.append(...score.yaku.map(({ name, han }) => yakuRow(name, score.yakuman ? 0 : han)));
    box.append(text('p', 'head', `${NAMES[player]} ${result.from === null ? 'ツモ' : 'ロン'}`), total, text('p', 'notes', notes.join('　')), handRow(hand, melds, player, game, tile), doraRow(game, score.yaku.some(({ name }) => name.endsWith('立直'))), list);
    return box;
  }));
  // あがりの点の動きは、板を閉じたあと、卓の上で見せる（transfer）
  if (first) $('points').replaceChildren();
  else rank(game.scores.map((score, i) => score + result.deltas[i]!), result.deltas, game, game.players.map(({ hand, drawn, melds }, seat) => result.tenpai[seat] ? handRow(drawn === null ? hand : [...hand, drawn], melds, seat, game) : null));
  const done = ask('次へ');
  // 演出を入れているときは、この板の上で、役を足しながら点を数える。結果を見せるのは、ここで 1 回だけ
  const counts = Boolean(first) && Boolean(fever?.on);
  const boxes = [...$('detail').children];
  const paint = (rows: number, part: number) => {
    for (const [i, box] of boxes.entries()) {
      for (const [n, line] of box.querySelectorAll<HTMLElement>('.yaku li').entries()) line.style.visibility = n < rows ? '' : 'hidden';
      box.querySelector('.total span')!.textContent = (part < 1 ? Math.round((result.winners[i]!.points * part) / 100) * 100 : result.winners[i]!.points).toLocaleString();
    }
  };
  if (counts) void fever.count(result.winners, paint, () => Boolean($('result').hidden) || !boxes[0]!.isConnected);
  else if (on('sound')) speaker?.song(first ? Math.max(...result.winners.map(({ score }) => tierOf(score))) : -1);
  return done.then(() => { if (counts) fever.rest(); return first ? transfer(game, result.deltas) : undefined; });
}
/** ドラと裏ドラ。裏ドラは、ここでしか見られない */
function doraRow(game: Game, lucky: boolean) {
  const row = text('p', 'notes luck', '');
  for (const [name, signs] of [['ドラ', game.indicators], ['裏ドラ', lucky && game.rules.lucky ? game.under : []]] as const) if (signs.length) row.append(text('span', '', name), ...signs.map((tile) => small(doraOf(kindOf(tile), game.seats) * 4 + 1)));
  return row;
}
/** あがりの点の動き。卓に戻って、それぞれの席の前で、持ち点が動いて、順位が入れ替わる。押せば、すぐ次へ進む */
async function transfer(game: Game, deltas: readonly number[]) {
  const box = $('moves');
  const before = [...game.scores];
  const after = before.map((score, seat) => score + deltas[seat]!);
  const [was, now] = [rankOf(before, game.spin), rankOf(after, game.spin)];
  const tags = before.map((_, seat) => {
    const tag = text('div', deltas[seat] ? 'lit' : '', '');
    const { x, y } = table.front(seat, 7);
    tag.style.left = `${x}px`;
    tag.style.top = `${y}px`;
    const who = text('div', 'who', '');
    who.append(text('b', '', ''), text('span', 'name', NAMES[seat]!));
    tag.append(who, text('span', 'change', deltas[seat] ? signed(deltas[seat]!) : ''), text('span', 'score', ''));
    return tag;
  });
  const paint = (part: number, places: readonly number[]) => { for (const [seat, tag] of tags.entries()) { tag.querySelector('b')!.textContent = `${places.indexOf(seat) + 1}位`; tag.querySelector('.score')!.textContent = (part < 1 ? Math.round((before[seat]! + deltas[seat]! * part) / 100) * 100 : after[seat]!).toLocaleString(); } };
  let over = false;
  const stop = () => { over = true; };
  box.replaceChildren(...tags);
  box.hidden = false;
  box.addEventListener('click', stop);
  window.addEventListener('keydown', stop);
  const hold = async (ms: number) => { for (let left = ms; left > 0 && !over; left -= 100) await wait(Math.min(100, left)); };
  // 前の点を読んでから、動いて、入れ替わって、読み終わるまで
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    paint(0, was);
    await hold(500);
    for (let n = 1; n <= 20 && !over; n++) { paint(n / 20, was); if (n % 3 === 1) loud()?.fx('数える', 0.2, undefined, { way: Math.floor(n / 4) }); await wait(30); }
  }
  paint(1, now);
  for (const [seat, tag] of tags.entries()) { tag.classList.toggle('moved', was.indexOf(seat) !== now.indexOf(seat)); tag.classList.toggle('up', was.indexOf(seat) > now.indexOf(seat)); }
  if (!over) clack(0.9);
  await hold(1500);
  box.removeEventListener('click', stop);
  window.removeEventListener('keydown', stop);
  box.hidden = true;
}
/** 開けた手を 1 段に並べる。あがり牌は、離して置く */
function handRow(hand: readonly number[], melds: readonly Meld[], player: number, game: Game, won: number | null = null) {
  const row = text('div', 'tiles', '');
  const called = melds.flatMap((meld) => meldTiles(meld, player, game.seats));
  const gap = text('span', 'gap', '');
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', hand.map(tileName).join(' ') + (won === null ? '' : `、あがり牌 ${tileName(won)}`));
  row.append(...hand.map((tile) => small(tile)), ...(won === null ? [] : [gap, small(won)]), ...called);
  // 全部が 1 段に入る大きさにする。鳴いた牌の横向きと、すき間の分も数える
  row.style.setProperty('--wide', String([...row.children].reduce((sum, one) => sum + (one.className === 'gap' ? 0.5 : one.classList.contains('side') ? 1.4 : 1), 0)));
  return row;
}
/** 全員の点。局の終わりは自分から席の順に、対局の終わりは順位の順に並べる。動きのあった人だけを明るくする */
function rank(scores: number[], deltas: number[] | null, game: Game, open: readonly (HTMLElement | null)[] = []) {
  const order = deltas ? [...scores.keys()] : game.ranking();
  const last = finals(scores);
  $('points').className = deltas ? '' : 'places';
  if (!deltas) $('result').className = 'sheet end';
  $('points').replaceChildren(...order.map((seat, place) => {
    const row = document.createElement('tr');
    const change = deltas ? deltas[seat]! : last[seat]!;
    row.className = (deltas ? open.length ? open[seat] : change : !seat) ? 'lit' : '';
    row.append(...(deltas ? [] : [text('th', '', String(place + 1))]), text('td', 'name', NAMES[seat]!), text('td', 'score', scores[seat]!.toLocaleString()), text('td', 'change', change || !deltas ? signed(change) : ''));
    if (open[seat]) { const cell = text('td', 'open', ''); cell.append(open[seat]!); row.append(cell); }
    return row;
  }));
}
function ask(label: string): Promise<void> {
  $('go').textContent = label;
  $('result').hidden = false;
  $('go').focus({ preventScroll: true });
  return new Promise((resolve) => {
    let timer = 0;
    const go = () => { clearTimeout(timer); $('go').classList.remove('count'); $('result').hidden = true; skip = () => {}; resolve(); };
    $('go').onclick = go;
    // 全自動なら、読めるくらい待って進む。ボタンの色が、残りの時間を見せる。途中で切ったら、進まない
    skip = () => {
      const ms = on('fast') ? 1500 : 4500;
      clearTimeout(timer);
      $('go').style.setProperty('--time', `${ms}ms`);
      $('go').classList.add('count');
      timer = window.setTimeout(() => { if (on('auto')) go(); else $('go').classList.remove('count'); }, ms);
    };
    if (on('auto')) skip();
    // 遠隔対戦では、1 人が見ているあいだ、みんなを待たせない
    else if (room) { $('go').style.setProperty('--time', '20000ms'); $('go').classList.add('count'); timer = window.setTimeout(go, 20_000); }
  });
}

async function tell(event: Happening) {
  const now = game!;
  miai?.note(now, event);
  // 次の局の手は、まだ見ていない。ツモ切りは、持ち越さない
  if (event.type === 'deal') $('toss').setAttribute('aria-pressed', 'false');
  if (fever.on && await cheer(now, event)) return;
  if (event.type === 'deal') { speaker?.song(null); $('doras').replaceChildren(); loud()?.shuffle(); await table.wash(now, wait); doras(now); table.show(now); await wait(900); } else if (event.type === 'draw') { table.show(now); await wait(event.player ? 260 : 180); } else if (event.type === 'discard') {
    table.show(now);
    setTimeout(() => clack(), on('fast') ? 40 : 130);
    status();
    await wait(event.player ? 420 : 260);
  } else if (event.type === 'say') { say(event.player, event.word); await wait(650); } else if (event.type === 'meld' || event.type === 'north') { table.show(now); clack(1.4); await wait(350); } else if (event.type === 'riichi') table.show(now);
  else if (event.type === 'dora') { if (!fever.on) loud()?.fx('ドラ', 0.4); doras(now); table.show(now); await wait(400); } else if (event.type === 'result') {
    note('');
    $('waits').hidden = true;
    table.show(now, event.result);
    await wait(1200);
    await showResult(now, event.result);
  }
}

/** 前に切ったとき、もうテンパイだったか */
let ready = false;
/** この局で、もう知らせた「満貫確定」などの高さ */
let told = 0;
/** 最後に切られた牌か、槓に足された牌。三家和で、どの牌だったかを見せる */
let last = { player: 0, tile: 0 };
function mind(event: Happening) {
  if (event.type === 'discard') last = { player: event.player, tile: event.tile };
  else if (event.type === 'meld' && /^(an|ka)kan$/.test(event.meld.type)) last = { player: event.player, tile: event.meld.tiles.at(-1)! };
}
/** 派手にするときの進め方。ふつうの進め方でよければ、false を返す */
async function cheer(now: Game, event: Happening): Promise<boolean> {
  mind(event);
  if (event.type === 'deal') {
    ready = false;
    told = 0;
    speaker?.song(null);
    $('doras').replaceChildren();
    loud()?.shuffle();
    await Promise.all([table.wash(now, wait), fever.deal(`${WINDS[now.roundWind]}${now.kyoku}局`, now.honba)]);
    doras(now);
    table.show(now);
    await wait(400);
  } else if (event.type === 'draw') {
    table.show(now);
    if (now.players[event.player]!.riichi) await fever.tense(event.player);
    await wait(130);
  } else if (event.type === 'discard') {
    table.show(now);
    fever.discard(event.player, now.left);
    status();
    if (!event.player) {
      // 満貫より上に届いたら、ひと目でわかるように。同じ高さでは、2 度言わない。自分の手だけで、ほかの人の手は調べもしない
      const sure = now.promised(0);
      const near = now.waitsOf(0).length > 0;
      if (sure?.title && sure.basic > told) { told = sure.basic; await fever.promise(sure.yakuman ? '役満' : sure.title); }
      else if (near && !ready && !now.players[0]!.riichi) fever.ready();
      ready = near;
    }
    // 自分で打つときは、何が切られたか読めるくらい待つ
    await wait(on('auto') ? 210 : 320);
  } else if (event.type === 'say') {
    // あがりの掛け声は、役といっしょに出す
    if (event.word === 'ツモ' || event.word === 'ロン') return true;
    if (event.word === '立直') await fever.riichi(event.player, NAMES[event.player]!); else await fever.call(event.player, event.word);
  } else if (event.type === 'north') {
    table.show(now);
    fever.laid('北', [event.tile], event.player);
    return false;
  } else if (event.type === 'meld') {
    table.show(now);
    const { type, tiles } = event.meld;
    fever.laid(type === 'chi' ? 'チー' : type === 'pon' ? 'ポン' : 'カン', tiles, event.player);
    return false;
  } else if (event.type === 'dora') {
    table.show(now);
    fever.laid('ドラ', now.indicators.slice(-1));
    return false;
  } else if (event.type === 'result') {
    note('');
    $('waits').hidden = true;
    table.show(now, event.result);
    if (event.result.winners.length) {
      if (event.result.from === 0 && !on('auto') && event.result.winners.some(({ score }) => tierOf(score) > 1)) await fever.ouch(event.result.winners[0]!.tile);
      await fever.win(event.result);
    } else await fever.nothing(event.result.title, event.result.title === '三家和' ? { players: now.players.flatMap((_, seat) => seat === last.player ? [] : [seat]), tile: last.tile } : undefined, event.result.deltas.indexOf(Math.max(...event.result.deltas)));
    await showResult(now, event.result);
  } else return false;
  return true;
}

/** #番号 を付けて開くと、いつも同じ山になる */
function dice(): () => number {
  const seed = Number(location.hash.slice(1));
  if (!Number.isInteger(seed) || seed <= 0) return Math.random;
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
  speaker?.song(null);
}

/** 1 回の対局。卓は、この画面が進める */
async function match(random: () => number, saved: Match | null = null) {
  if (!room) NAMES = PLACES[seats()];
  const winds = document.querySelector<HTMLInputElement>('input[name=winds]:checked')?.value === '2' ? 2 : 1;
  helped = on('auto') || Boolean(saved?.helped);
  tally = readTally(saved?.extra) ?? blank();
  const who = rivals();
  own = who[0]!;
  if (engine) {
    await engine.start(winds === 1, who.map((one) => one === 'robot' ? 'B' : one));
    miai = new Player(engine.feed, (seat) => who[seat] !== 'robot' && (seat > 0 || on('auto') || on('advice')));
  } else miai = null;
  const others = who.slice(1).map((one) => one === 'robot' ? robot : miai ?? robot);
  // 友だちと打つときは、起家を抽選する
  const house = saved?.rules ?? rules();
  const spin = saved?.spin ?? (room ? Math.floor(random() * seats()) : 0);
  const old = room || saved ? null : paused();
  if (old) archive(old);
  const log: Match = saved ?? { id: Math.random().toString(36).slice(2), at: Date.now(), seats: seats(), winds, rules: house, spin, who, ...(room ? { names: [...room.names] } : {}), helped, auto: on('auto'), hands: [] };
  await run(others, random, winds, house, spin, log);
}
/** 離れているあいだに、ほかの人が卓を引き継いだ。この画面の対局は、そこでやめる */
const OUSTED = new Error('卓を引き継がれた');
let stint = 0;
async function run(others: Brain[], random: () => number, winds: 1 | 2, house: Rules, spin: number, log: Match, mark: Mark | null = null) {
  const [friends, mine] = [room, stint];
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
    fever.join(now.players.filter(({ riichi }) => riichi).length);
    const sure = now.promised(0); [ready, told] = [now.waitsOf(0).length > 0, sure?.title ? sure.basic : 0];
    status();
  };
  const now = game = new Game([{ turn: (...all) => { reveal(); return me.turn(...all); }, call: (...all) => { reveal(); return me.call(...all); } }, ...others.map((one) => friends ? friends.brain(one) : one)], async (event) => {
    if (mine !== stint) throw OUSTED;
    friends?.tell(now, event);
    if (now.following) { hidden = true; miai?.note(now, event); mind(event); return; }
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
    Object.assign(log, { helped, auto: on('auto') });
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
async function finale(game: Game, winds: 1 | 2) {
  const place = game.ranking().indexOf(0) + 1;
  $('title').className = 'hush';
  $('title').textContent = '終局';
  // 成績に残すのは、自分 1 人で AI と打ったときだけ。見せるのは、始まりの画面
  if (!helped && !room) { keep({ place, score: game.scores[0]!, winds, ...(game.seats === 3 ? { seats: 3 } : {}), tally }); gather(); }
  $('detail').replaceChildren();
  rank(game.scores, null, game);
  if (on('sound')) { speaker?.song(6); loud()?.fx('終局', 0.5, undefined, { way: place === game.seats ? 3 : place - 1 }); }
  $('look').hidden = Boolean(room) || !archived().length;
  await ask(room ? '卓に戻る' : 'もう一度');
  $('look').hidden = true;
}
async function play(saved: Match | null = null) {
  const random = dice();
  if (!saved) await rehearse();
  for (await match(random, saved); ;) await match(random);
}
/** 牌譜。見ているあいだは、もとの卓と画面をよけておく */
const viewer = canDraw ? new Viewer({
  places: PLACES,
  enter(viewing) { document.body.classList.toggle('viewing', viewing); table.spare = viewing ? 60 : 0; if (!viewing) { table.peek = false; $('waits').hidden = true; } },
  peek(open) { table.peek = open; },
  async miai(seats, part) {
    const found = minds[seats] ?? await Miai.load(seats, part);
    return minds[seats] = found;
  },
  choice({ word, tiles, part, mine }) {
    const one = text('span', mine ? 'mine' : '', word);
    one.append(...tiles.map((tile) => small(unpai(tile))), `${Math.round(part * 100)}%`);
    return one;
  },
  tags(names) { label(names.map((name) => ({ name, gone: false }))); },
  show(mirror, result, jump) { game = mirror; table.show(mirror, result, jump); doras(mirror); status(); note(''); if (result) $('waits').hidden = true; },
}) : null!;
async function look(sheet: HTMLElement) {
  const [old, sign] = [game, [...$('tags').childNodes]];
  sheet.hidden = true;
  // 全自動のままだと、見ているあいだに、次の対局が始まる
  if (on('auto')) $('auto').click();
  const fires = fever.on;
  fever.on = false;
  await viewer.open();
  game = old;
  fever.on = fires;
  $('tags').replaceChildren(...sign);
  table.show(old, null, true);
  table.onMove();
  if (old) doras(old); else $('doras').replaceChildren();
  sheet.hidden = false;
}
if (canDraw) {
  $('look').onclick = () => look($('result'));
  $('kifu').onclick = () => look($('start'));
}
/** 打ちかけの対局があれば、いちばん上に出す */
function offer() {
  const match = paused();
  const mark = match?.next ?? match?.hands.at(-1)?.mark;
  $('resume').hidden = !mark;
  $('begin').classList.toggle('plain', Boolean(mark));
  if (match && mark) $('resume').querySelector('small')!.textContent = mark.over ? '終局' : `${WINDS[Math.floor(mark.round / match.seats)]}${mark.round % match.seats + 1}局`;
  return match;
}
/** 始まりの画面を、打ちかけの対局と同じ選び方にする */
function recall({ seats, winds, rules, who, auto }: Match) {
  const check = (name: string, value: string) => { document.querySelector<HTMLInputElement>(`input[name=${name}][value='${value}']`)!.checked = true; };
  check('seats', String(seats));
  check('winds', String(winds));
  for (const one of switches) one.checked = rules[one.value as keyof Rules];
  fit();
  for (const [i, style] of who.entries()) check(`rival${seats === 3 && i === 2 ? 3 : i}`, style);
  picked = true;
  gather();
  if (auto && !on('auto')) $('auto').click();
}
/** 自分の席を選んでいなければ、相手に合わせる。相手がみんな軽い AI なら、重みを読まずに始められる */
function suit() {
  if (picked) return;
  const style = [1, 3, ...(seats() === 3 ? [] : [2])].every((side) => chosen(side) === 'robot') ? 'robot' : 'B';
  document.querySelector<HTMLInputElement>(`input[name=rival0][value=${style}]`)!.checked = true;
}
/** Miai が知らないルールのあいだは、Miai を選べなくして、軽い AI に替える。戻したら、前に選んでいたものに戻す */
const before = new Map<string, HTMLInputElement>();
function fit() {
  const knows = miaiKnows(rules());
  for (const one of document.querySelectorAll<HTMLInputElement>('.rival input')) {
    if (one.value === 'robot') continue;
    if (!knows && one.checked) { before.set(one.name, one); document.querySelector<HTMLInputElement>(`input[name=${one.name}][value=robot]`)!.checked = true; }
    one.disabled = !knows;
  }
  if (knows) { for (const one of before.values()) one.checked = true; before.clear(); }
  suit();
}
/** 選んだ人数に、相手の段と成績を合わせる */
function gather() {
  const mine = only(load(), seats());
  // 段を消すと枠が縮むので、暗くして残す
  $<HTMLFieldSetElement>('across').disabled = seats() === 3;
  $('kifu').hidden = !archived().length;
  suit();
  // もう片方の人数の成績があれば、ここの場所は空けておく
  $('record').hidden = !load().length;
  $('record').classList.toggle('none', !mine.length);
  if (!mine.length) $<HTMLDetailsElement>('record').open = false;
  $('record').querySelector('summary')!.textContent = summary(mine);
  const { places, facts, yaku } = detail(mine, seats());
  $('places').replaceChildren(...places.map((part, i) => { const one = text('li', '', part); one.prepend(text('small', '', `${i + 1} 位`)); return one; }));
  $('facts').replaceChildren(...facts.map(([name, value]) => { const one = text('div', '', ''); one.append(text('dt', '', name), text('dd', '', value)); return one; }));
  $('wins').replaceChildren(...yaku.map(([name, n]) => { const one = text('li', '', name); one.append(text('span', '', String(n))); return one; }));
  $('forget').textContent = '消す';
}
if (canDraw) {
  for (const one of document.querySelectorAll<HTMLInputElement>('input[name=seats]')) one.onchange = gather;
  for (const one of document.querySelectorAll<HTMLInputElement>('.rival input')) one.onchange = () => { picked ||= one.name === 'rival0'; suit(); };
  for (const one of switches) one.onchange = fit;
  fit();
  gather();
  // まちがえて押しても消えないように、2 回目で消す
  $('forget').onclick = () => { if ($('forget').textContent === '本当に?') { forget(seats()); gather(); } else $('forget').textContent = '本当に?'; };
}
if (canDraw) $('watch').onclick = () => { if (!on('auto')) $('auto').click(); $('begin').click(); };
const STARTS = ['resume', 'begin', 'watch', 'friends', 'open'];
/** 1 人でも Miai がいたら、読み込む。友だちと打つときは、自分の席は、選んであるときだけ数える。だめなら、軽い AI で始める */
async function invite() {
  engine = minds[seats()] ?? null;
  if (engine || rivals().slice(room && !picked ? 1 : 0).every((one) => one === 'robot')) return;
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
/** 音は、押した瞬間でないと鳴らせるようにならない */
const warm = () => { try { speaker ??= new Sound(new AudioContext(), new Kiln()); } catch { /* 音が出せなくても遊べる */ } };
/**
 * 止まった音を、起こす。iPhone と iPad は、ほかのアプリの音、電話、画面の消灯で、ページの音を丸ごと止めて、戻ってきても止めたままにすることがある。
 * 起こしても時計が進まなければ、作り直す。作り直すのは、押したときだけ。押した瞬間でないと、鳴らせるようにならないため
 */
let stuck: { time: number; since: number } | null = null;
function rouse(pressed: boolean) {
  const box = speaker?.box as AudioContext | undefined;
  if (!box || document.hidden) return;
  const now = performance.now();
  if (!stuck || box.currentTime !== stuck.time) stuck = { time: box.currentTime, since: now };
  else if (pressed && now - stuck.since > 1000) {
    [speaker, stuck] = [null, null];
    void box.close().catch(() => { /* もう閉じている */ });
    warm();
    return;
  }
  if (box.state !== 'running') void box.resume().catch(() => { /* 次に押したときに、もう一度 */ });
}
for (const name of ['pointerup', 'click', 'keydown']) document.addEventListener(name, () => rouse(true), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => rouse(false));
for (const name of ['pageshow', 'focus']) window.addEventListener(name, () => rouse(false));
if (canDraw) {
  const sit = async (saved: Match | null = null) => {
    warm();
    if (saved) recall(saved);
    await invite();
    $('start').hidden = true;
    void play(saved);
  };
  $('begin').onclick = () => sit();
  offer();
  $('resume').onclick = () => sit(offer());
  // 打ったところまでは、いつもしまってある
  $('pause').onclick = () => location.reload();
}

// ---- 遠隔対戦 ----
/** 1 人の人を待つのは、ここまで。過ぎたら、全自動に切り替わる。押せば、いつでも戻れる */
const PATIENCE = 60_000;
const HURRY = 15_000;
const NAP = 5_000;
async function limit<T>(work: T | Promise<T>): Promise<T> {
  const clock = $('clock');
  const timers = [
    setTimeout(() => { clock.style.setProperty('--time', `${HURRY}ms`); clock.hidden = false; }, PATIENCE - HURRY),
    setTimeout(() => { if (!on('auto')) { lapsed = true; $('auto').click(); } }, PATIENCE),
  ];
  // 画面を見ていないなら、その番だけ AI が打つ
  let nap = 0;
  const look = () => { clearTimeout(nap); if (document.hidden) nap = window.setTimeout(() => skip(), NAP); };
  look();
  document.addEventListener('visibilitychange', look);
  try { return await work; } finally { [...timers, nap].forEach((one) => clearTimeout(one)); document.removeEventListener('visibilitychange', look); clock.hidden = true; }
}
const patient: Brain = { turn: (...all) => limit(human.turn(...all)), call: (...all) => limit(human.call(...all)) };

/** 名札。人が座っている席にだけ出す。いなくなった人は、薄くなって、AI の印が付く */
const ROBOT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M5 9h14v10H5zM2 12v4M22 12v4M9 13v2M15 13v2"/></svg>';
const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.200-8 8-8s8 3 8 8"/></svg>'.replace('.200', '.2');
const icon = (svg: string) => { const one = document.createElement('i'); one.innerHTML = svg; return one; };
function label(seats: readonly { name: string | null; gone: boolean }[]) {
  $('tags').replaceChildren(...seats.flatMap(({ name, gone }, i) => {
    if (!i || !name) return [];
    const one = text('b', gone ? 'gone' : '', name);
    one.dataset.seat = String(i);
    if (gone) one.prepend(icon(ROBOT));
    return [one];
  }));
  placeTags();
}
function seat(names: readonly (string | null)[], gone: readonly boolean[], you: number) {
  const at = (i: number) => (i + you) % names.length;
  const places = PLACES[names.length === 3 ? 3 : 4];
  NAMES = names.map((_, i) => i ? names[at(i)] ?? places[i]! : places[0]);
  label(names.map((_, i) => ({ name: names[at(i)]!, gone: gone[at(i)]! })));
  $('members').replaceChildren(...names.map((name, i) => {
    const one = text('li', i === you ? 'me' : name ? '' : 'ai', '');
    one.append(icon(name ? PERSON : ROBOT), text('span', '', name ?? 'AI'));
    if (i === you) one.append(text('small', '', 'あなた'));
    return one;
  }));
}
/** 待ち合わせで、この卓の決まりを見せる。変えられるのは、卓を動かす人だけ */
const house = [...document.querySelectorAll<HTMLInputElement>('input[name=house]')];
function posted({ rules, ai, role }: Room) {
  for (const one of house) { one.checked = one.value === 'ai' ? ai : rules[one.value as keyof Rules]; one.disabled = role !== 'host'; }
  permit();
}
for (const one of house) one.onchange = () => {
  for (const same of switches) same.checked = house.find(({ value }) => value === same.value)!.checked;
  fit();
  room!.agree(rules(), house.find(({ value }) => value === 'ai')!.checked);
  permit();
};
function placeTags() {
  const { clientWidth } = $('stage');
  for (const one of $('tags').children as HTMLCollectionOf<HTMLElement>) {
    const { x, y } = table.front(Number(one.dataset.seat), 12.6);
    const half = one.offsetWidth / 2 + 6;
    Object.assign(one.style, { left: `${Math.min(clientWidth - half, Math.max(half, x))}px`, top: `${Math.max(18, y)}px` });
  }
}

const view = (name: 'solo' | 'door' | 'lobby') => { for (const one of ['solo', 'door', 'lobby']) $(one).hidden = one !== name; gather(); if (name !== 'solo') $('record').hidden = true; $('start').hidden = false; };
const state = (text: string) => { $('state').textContent = text; };
const field = (id: string) => $<HTMLInputElement>(id);
/** 対局が始まったあとで部屋がなくなったら、はじめから */
function over(why: string) {
  room?.leave();
  $('over').querySelector('h2')!.textContent = why;
  $('over').hidden = false;
  $('again').focus();
}
$('again').onclick = () => location.reload();

/** 抜けた人の代わりに、ほかの人が卓を動かし始めた */
function again() {
  const one = text('p', 'again', '抜けた人がいるので、この局を配り直します');
  one.setAttribute('role', 'status');
  $('stage').append(one);
  setTimeout(() => one.remove(), 5000);
}

/** 届いた順に、1 つずつ見せる */
let shown: Promise<void> = Promise.resolve();
let asking: Promise<void> | null = null;
let far: Mirror | null = null;
let you = 0;
let names: (string | null)[] = [];
/** 卓につく側の、今の対局の記録。結果が出るたびに、終わった局が届く */
let notes: Match | null = null;
function jot(now: Mirror, packed: unknown) {
  try {
    const hand = turned(readHand(packed, now.seats), you);
    notes ??= { id: Math.random().toString(36).slice(2), at: Date.now(), seats: now.seats, winds: now.winds, rules: now.rules, spin: now.spin, who: Array.from({ length: now.seats }, () => 'robot'), names: now.scores.map((_, i) => names[(i + you) % names.length] ?? null), helped, auto: false, hands: [] };
    notes.hands.push(hand);
    notes.next = now.mark!;
  } catch (error) { console.warn('牌譜に残せませんでした', error); }
}
function file() { if (notes) archive(notes); notes = null; }
async function follow(item: Item) {
  if (item.kind === 'members') {
    you = item.you;
    names = item.names;
    seat(item.names, item.gone, you);
    document.querySelector<HTMLInputElement>(`input[name=seats][value='${item.names.length}']`)!.checked = true;
    // 卓を引き継ぐこともあるので、選んだことにしておく
    for (const one of switches) one.checked = item.rules[one.value as keyof Rules];
    fit();
    posted(room!);
    if (item.playing) return;
    // 切れているあいだに、対局が終わっていた
    if (far) { if (asking) { skip(); await asking; asking = null; } far = null; file(); lounge(); }
    state('始まるのを、待っています');
    return;
  }
  // 次のことが起きたなら、聞かれていたことは、もう終わっている
  if (asking) { skip(); await asking; asking = null; }
  // 終局をもう見た人には、2 度は見せない
  if (item.kind === 'drop' || (!far && item.kind === 'event' && item.event.type === 'end')) return;
  far ??= new Mirror(item.kind === 'ask' ? 4 : item.view.scores.length, (a, b) => table.swap(a, b));
  game = far;
  if (item.kind === 'ask') {
    const ask = far.asked(item.ask);
    const [mine, from] = [far, room!];
    asking = Promise.resolve(ask.kind === 'turn' ? patient.turn(mine, 0, ask.options) : patient.call(mine, 0, ask.options)).then((answer) => from.reply(item.q, mine.reply(answer)));
    return;
  }
  const before = far.mark;
  far.take(item.view, you);
  // 卓を動かす人が代わると、同じ局が、もう 1 度配られる
  if (item.kind === 'event' && item.event.type === 'deal' && before && before.round === far.mark?.round && before.honba === far.mark.honba) again();
  if (!$('start').hidden) { $('start').hidden = true; party(); }
  if (item.kind === 'sync') { table.show(far, null, true); doras(far); status(); return; }
  if (item.event.type === 'result' && item.hand) jot(far, item.hand);
  await tell(far.hear(item.event));
  if (item.event.type === 'end') { file(); await finale(far, far.winds); far = null; lounge(); state('始まるのを、待っています'); }
}
/** この画面が進めている対局。終わるか、ほかの人に引き継がれるまで */
let running: Promise<void> = Promise.resolve();
function lead(work: () => Promise<void>) {
  const mine = stint;
  return running = work().then(() => { if (mine !== stint) return; room!.finish(); lounge(); }, (error: unknown) => { if (error !== OUSTED) throw error; });
}
/** いなくなった人から、卓を引き継ぐ。見えない牌は誰も知らないので、その局は配り直す */
async function inherit() {
  if (asking) { skip(); await asking; asking = null; }
  const [last, log] = [far, notes];
  far = notes = null;
  miai = null;
  $('open').hidden = false;
  posted(room!);
  if (room!.role !== 'host') return;
  // 引き継いだ対局は待たない。待つと、もう 1 度引き継がれたときに、届いたものを見せられない
  if (last?.mark && !last.mark.over) again();
  void lead(async () => { if (last?.mark) await run(Array.from({ length: last.seats - 1 }, () => robot), dice(), last.winds, last.rules, last.spin, log ?? { id: Math.random().toString(36).slice(2), at: Date.now(), seats: last.seats, winds: last.winds, rules: last.rules, spin: last.spin, who: Array.from({ length: last.seats }, () => 'robot'), names: [...room!.names], helped, auto: false, hands: [] }, last.mark); }).catch((error: unknown) => { console.warn(error); over('卓を読めませんでした'); });
}
/** 対局と対局のあいだの、待ち合わせ */
function lounge() { speaker?.groove(0); speaker?.song(null); fever.on = false; view('lobby'); }

function news(one: News) {
  if (one.type === 'item') {
    behind++;
    shown = shown.then(() => follow(one.item)).catch((error: unknown) => { console.warn(error); over('卓を読めませんでした'); }).finally(() => { behind--; });
  } else if (one.type === 'members') seat(one.names, one.gone, 0);
  else if (one.type === 'host') { $('open').hidden = false; posted(room!); state(''); }
  else if (one.type === 'guest') { $('open').hidden = true; posted(room!); miai = null; }
  else if (one.type === 'seek') { $('open').hidden = true; posted(room!); state('部屋をさがしています'); }
  else if (one.type === 'heir') shown = shown.then(inherit);
  else if (one.type === 'ousted') {
    stint++;
    $('open').hidden = true;
    skip();
    if (!$('result').hidden) $('go').click();
    shown = shown.then(() => running).catch(() => {});
  } else if (one.type === 'lost') $('line').hidden = false;
  else if (one.type === 'back') $('line').hidden = true;
  else over(one.type === 'full' ? 'この卓は、もういっぱいです' : '部屋が閉じました');
}

/** 合言葉の入ったリンクで開いたら、入れてある */
const invited = (() => { try { return decodeURIComponent(location.hash).match(/^#合言葉=(.+)/)?.[1] ?? ''; } catch { return ''; } })();
const NAME = 'slop-mahjong-name';
function knock(word = '') {
  field('word').value = word;
  try { field('name').value ||= localStorage.getItem(NAME) ?? ''; } catch { /* 覚えていなくても、困らない */ }
  view('door');
}
async function enter() {
  const word = field('word').value.trim();
  field('word').setCustomValidity(tidy(word).length < SHORTEST ? `合言葉は、${SHORTEST} 文字から` : '');
  if (!field('word').reportValidity()) return;
  warm();
  const name = nameFor(field('name').value);
  try { localStorage.setItem(NAME, field('name').value); } catch { /* 覚えられなくても、遊べる */ }
  history.replaceState(null, '', `#合言葉=${encodeURIComponent(word)}`);
  $('pass').textContent = word;
  $('members').replaceChildren();
  $('open').hidden = true;
  view('lobby');
  state('部屋をさがしています');
  const shelf = (() => { try { return sessionStorage; } catch { return null; } })();
  room = await Room.enter(word, name, await whoami(shelf), seats(), news);
  room.agree(rules(), false);
  posted(room);
  const mine = room;
  setTimeout(() => { if (room === mine && !mine.up) state('中継につながりません。しばらく待つか、時間をおいて試してください'); }, 15_000);
  // 画面が消えると、卓も止まってしまう
  const awake = () => { if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => {}); };
  awake();
  document.addEventListener('visibilitychange', () => { awake(); if (document.hidden) mine.rest(); else mine.wake(); });
}
if (canDraw) {
  $('friends').onclick = () => knock();
  $('back').onclick = () => view('solo');
  $('any').onclick = () => { field('word').value = anyWord(); field('word').setCustomValidity(''); };
  field('word').oninput = () => field('word').setCustomValidity('');
  $<HTMLFormElement>('door').onsubmit = (event) => { event.preventDefault(); void enter(); };
  $('leave').onclick = () => { room?.leave(); location.reload(); };
  $('share').onclick = async () => {
    const label = $('share').querySelector('span')!;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: '3D麻雀', text: `合言葉は「${$('pass').textContent}」`, url: location.href }); return; }
      await navigator.clipboard.writeText(location.href);
      label.textContent = 'リンクをコピーしました';
    } catch (error) { if ((error as Error).name !== 'AbortError') label.textContent = 'コピーできませんでした。合言葉を伝えてください'; }
    setTimeout(() => { label.textContent = '友だちに送る'; }, 2500);
  };
  $('open').onclick = async () => {
    warm();
    await invite();
    // 読み込んでいるあいだに、ほかの人の卓についたなら、始めない
    if (room!.role !== 'host') return;
    $('start').hidden = true;
    room!.start();
    await lead(() => match(dice()));
  };
  window.addEventListener('pagehide', () => room?.leave());
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted && room) location.reload(); });
  if (invited) knock(invited.slice(0, 30));
}
