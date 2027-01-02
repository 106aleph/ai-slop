// 自分の席。牌を切る、鳴く、立直するボタンと、全自動、助言、勝手にすることの切り替え。
import { robot, visible } from './ai.ts';
import { canDraw, desk, fever, small, table, tileName, wait } from './desk.ts';
import type { Brain, Call, CallOptions, Turn, TurnOptions } from './game.ts';
import { read } from './guide.ts';
import { callBy, turnBy } from './habits.ts';
import { $, note, on, text } from './page.ts';
import { shanten, waits } from './shanten.ts';
import { placeTags } from './tags.ts';
import { countKinds, kindOf, nameOf } from './tiles.ts';

let turn: { options: TurnOptions; answer: (turn: Turn) => void; riichi: boolean; /** 助言。まだ考えているあいだは null */ tip: Turn | null } | null = null;
const brain = (): Brain => desk.own === 'robot' ? robot : desk.miai ?? robot;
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
  if (desk.game) table.show(desk.game);
}
$('auto').onclick = () => {
  $('auto').setAttribute('aria-pressed', String(!on('auto')));
  if (!on('auto')) lapsed = false;
  party();
  if (!on('auto')) { $('go').classList.remove('count'); return; }
  desk.helped = true;
  desk.skip();
};
for (const id of ['advice', 'guide', 'win', 'quiet', 'toss', 'fast']) $(id).onclick = () => $(id).setAttribute('aria-pressed', String(!on(id)));
/** 勝手にすること。もう聞かれていることにも、入れたらすぐ効く */
const habits = () => ({ win: on('win'), toss: on('toss'), quiet: on('quiet') });
let urge: () => void = () => {};
for (const id of ['win', 'quiet', 'toss']) $(id).addEventListener('click', () => urge());
$('advice').addEventListener('click', () => tip());
$('guide').addEventListener('click', () => status());
/** 自分の番に、AI ならどうするか聞いておく */
function tip() {
  const mine = turn;
  if (!mine || !desk.game) return;
  if (!on('advice')) { mine.tip = null; table.tip = -1; for (const one of $('actions').children) one.classList.remove('tip'); table.show(desk.game); return; }
  if (mine.tip) { point(mine.tip); return; }
  void Promise.resolve(brain().turn(desk.game, 0, mine.options)).then((want) => { if (turn !== mine || !on('advice')) return; mine.tip = want; point(want); });
}
/** ボタンに合わせる。全自動では使わないボタンは、しまっておく */
export function party() {
  fever.on = Boolean(desk.game) && on('show');
  permit();
  $('habits').hidden = !desk.game || on('auto');
}
/** 考えすぎて、全自動に切り替わったところ。止めてある部屋でも、自分で打つのに戻れるよう、ボタンを残す */
let lapsed = false;
/** 全自動と助言。友だちと打つときは、卓を動かす人が許したときだけ使える */
export function permit() {
  const barred = Boolean(desk.room && !desk.room.ai);
  if (barred && on('auto') && !lapsed) { $('auto').setAttribute('aria-pressed', 'false'); $('go').classList.remove('count'); }
  if (barred && on('advice')) { $('advice').setAttribute('aria-pressed', 'false'); tip(); }
  $('auto').hidden = barred && !on('auto');
  $('advice').hidden = on('auto') || barred;
}
$('show').onclick = () => { $('show').setAttribute('aria-pressed', String(!on('show'))); party(); };
/** 待ちを、牌の絵と残りの枚数で出す。待っていなければ、しまう */
function showWaits(hand: number[]) {
  const me = desk.game!.players[0]!;
  const mine = waits(countKinds(hand), me.melds.length);
  const seen = visible(desk.game!, 0);
  const gone = mine.length > 0 && ((me.missed && !turn) || [...me.river.map(({ tile }) => tile), ...desk.game!.held(0).filter((tile) => !hand.includes(tile))].some((tile) => mine.includes(kindOf(tile))));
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
/** 手牌の上に、見えないボタンを重ねる。指でもキーボードでも読み上げでも、同じように切れる */
if (canDraw) table.onMove = () => {
  const host = $('hand');
  const held = desk.game?.held(0) ?? [];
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
    button.setAttribute('aria-label', `${tileName(tile)}${tile === desk.game?.players[0]!.drawn ? '（ツモ）' : ''}`);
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
  if (table.lifted === tile || !desk.game) return;
  table.lifted = turn && tile >= 0 && (turn.riichi ? turn.options.riichi : turn.options.discards).includes(tile) ? tile : -1;
  table.hovered = tile;
  table.show(desk.game);
  status();
}
export function status() {
  if (!desk.game?.players.length) return;
  const held = desk.game.held(0);
  // 自分の番は、切ろうとしている牌を除いた形で見る
  showWaits(turn && table.lifted >= 0 ? held.filter((tile) => tile !== table.lifted) : desk.game.players[0]!.hand);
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
export const human: Brain = {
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
      desk.skip = () => { void Promise.resolve(brain().turn(game, me, options)).then((want) => { if (turn === mine) finish(want); }); };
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
    if (fever.on && options.ron) fever.chance(true, desk.last.tile);
    if (soon) return wait(900).then(() => soon);
    return new Promise((answer) => {
      let over = false;
      const done = (call: Call) => { if (over) return; over = true; $('actions').replaceChildren(); note(''); table.hovered = table.tip = -1; desk.skip = () => {}; answer(call); };
      desk.skip = () => { void Promise.resolve(brain().call(game, me, options)).then(done); };
      urge = () => { const want = callBy(habits(), options); if (want) done(want); };
      table.hovered = options.tile;
      table.show(game);
      note(`${desk.names[options.from]}が切った ${tileName(options.tile)}`);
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
  const look = () => { clearTimeout(nap); if (document.hidden) nap = window.setTimeout(() => desk.skip(), NAP); };
  look();
  document.addEventListener('visibilitychange', look);
  try { return await work; } finally { [...timers, nap].forEach((one) => clearTimeout(one)); document.removeEventListener('visibilitychange', look); clock.hidden = true; }
}
export const patient: Brain = { turn: (...all) => limit(human.turn(...all)), call: (...all) => limit(human.call(...all)) };
