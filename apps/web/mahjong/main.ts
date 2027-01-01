import { respond, robot, think, visible } from './ai.ts';
import { small } from './art.ts';
import { Fever } from './fever.ts';
import { Game, type Brain, type Call, type CallOptions, type Happening, type Result, type Turn, type TurnOptions } from './game.ts';
import { forget, keep, load, placeOf, summary } from './record.ts';
import { shanten, waits } from './shanten.ts';
import { Table } from './table.ts';
import { finals } from './score.ts';
import { countKinds, doraOf, kindOf, lay, nameOf, tileName, WINDS, type Meld } from './tiles.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const NAMES = ['あなた', '下家', '対面', '上家'];
/** 3D が使えなければ、そう言って、始められないようにする */
const canDraw = (() => { try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; } })();
if (!canDraw) {
  $('start').querySelector('h2')!.textContent = '卓を出せませんでした';
  const why = document.createElement('p');
  why.textContent = 'このブラウザーでは 3D の絵が使えません。ほかのブラウザーで開いてください。';
  $('start').querySelector('div')!.replaceChildren($('start').querySelector('h2')!, why);
}
const table = canDraw ? new Table($('table'), matchMedia('(prefers-reduced-motion: reduce)').matches) : null!;
let game: Game | null = null;
let turn: { options: TurnOptions; answer: (turn: Turn) => void; riichi: boolean } | null = null;

const on = (id: string) => $(id).getAttribute('aria-pressed') === 'true';
/** 同じ AI に、自分ならどうするか聞く。見えている牌だけで考えるので、ずるではない */
function advise(now: any): string {
  for (let 行き先 = now.type === 'discard' ? 1 : 2; ; ) {
    if (行き先 === 1) return `${tileName(now.tile)}を切${['る', 'って立直'][Number(!!now.riichi)]}`;
    if (行き先 === 3) return `${now}`;
    // now は、ここで言葉になる
    now = `${{ tsumo: 'ツモ', ron: 'ロン', ankan: 'カン', kakan: 'カン', kan: 'カン', nine: '流す', pass: '見送る', pon: 'ポン', chi: 'チー' }[now.type as 'ron']}${now.use ? `（${now.use.map(tileName).join('と')}で）` : ''}`;
    行き先 = 3;
  }
}
/** 全自動。自分の席も AI が打って、結果も勝手に進む。答えを待っているものがあれば、代わりに答える */
let skip: () => void = () => {};
/** この対局で、1 度でも全自動にしたか */
let helped = false;
$('auto').onclick = () => {
  $('auto').setAttribute('aria-pressed', String(!on('auto')));
  party();
  if (!on('auto')) return;
  helped = true;
  skip();
};
for (const id of ['advice', 'quiet', 'fast', 'sound']) $(id).onclick = () => $(id).setAttribute('aria-pressed', String(!on(id)));
$('advice').addEventListener('click', () => { if (turn) status(); });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, on('fast') ? ms * 0.2 : ms));

// 牌を置く音。短い雑音を、その場で作る
let speaker: AudioContext | null = null;
function clack(strength = 1) {
  if (!on('sound') || !speaker) return;
  const length = 0.05;
  const buffer = speaker.createBuffer(1, speaker.sampleRate * length, speaker.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (speaker.sampleRate * 0.006));
  const source = new AudioBufferSourceNode(speaker, { buffer, playbackRate: 0.85 + Math.random() * 0.3 });
  source.connect(new BiquadFilterNode(speaker, { type: 'bandpass', frequency: 2300, Q: 1.2 })).connect(new GainNode(speaker, { gain: 0.5 * strength })).connect(speaker.destination);
  source.start();
}

// 全自動のあいだだけ、派手にする
const fever = canDraw ? new Fever({
  host: $('stage'), table: $('table'), front: (seat) => table.front(seat), sprite: (tile) => small(table.art, tile),
  still: matchMedia('(prefers-reduced-motion: reduce)').matches, sound: () => on('sound') ? speaker : null, wait: (ms) => wait(ms), live: () => on('auto') && on('show'),
}) : null!;
/** 全自動と演出のボタンに合わせる。全自動では使わないボタンは、しまっておく */
function party() {
  fever.on = Boolean(game) && on('auto') && on('show');
  $('show').hidden = !on('auto');
  for (const id of ['advice', 'quiet']) $(id).hidden = on('auto');
}
$('show').onclick = () => { $('show').setAttribute('aria-pressed', String(!on('show'))); party(); };

const note = (text: string) => { $('note').textContent = text; };
/** 待ちと、残りの枚数を言葉にする */
function describe(game: Game, hand: number[]): string {
  const me = game.players[0]!;
  const mine = waits(countKinds(hand), me.melds.length);
  if (!mine.length) return '';
  const seen = visible(game, 0);
  const left = mine.reduce((sum, kind) => sum + 4 - seen[kind]!, 0);
  const gone = [...me.river.map(({ tile }) => tile), ...game.held(0).filter((tile) => !hand.includes(tile))].some((tile) => mine.includes(kindOf(tile)));
  return `待ち ${mine.map(nameOf).join(' ')}（残り ${left} 枚）${gone || (me.missed && !turn) ? '　フリテン' : ''}`;
}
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
  $('note').style.bottom = `${floor - low + 14}px`;
};
function lift(tile: number) {
  if (table.lifted === tile || !game) return;
  table.lifted = turn && tile >= 0 && (turn.riichi ? turn.options.riichi : turn.options.discards).includes(tile) ? tile : -1;
  table.hovered = tile;
  table.show(game);
  status();
}
function status() {
  if (!game) return;
  const held = game.held(0);
  if (turn && table.lifted >= 0) note(describe(game, held.filter((tile) => tile !== table.lifted)) || (turn.riichi ? '' : turnNote()));
  else if (turn) note(turnNote());
  else note(describe(game, game.players[0]!.hand));
}
const turnNote = () => turn?.riichi ? '立直して切る牌を選んでください' : game!.players[0]!.riichi ? describe(game!, game!.players[0]!.hand) : on('advice') ? `AI なら、${advise(think(game!, 0, turn!.options))}` : 'あなたの番です';

function throwTile(tile: number) {
  if (!turn || !(turn.riichi ? turn.options.riichi : turn.options.discards).includes(tile)) return;
  finish({ type: 'discard', tile, riichi: turn.riichi });
}
function finish(answer: Turn) {
  const now = turn!;
  turn = null;
  table.lifted = table.hovered = -1;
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
  if (tiles.length) { button.append(...tiles.map((tile) => small(table.art, tile))); button.setAttribute('aria-label', `${label} ${tiles.map(tileName).join(' ')}`); }
  button.onclick = () => go(button);
  $('actions').append(button);
}

const human: Brain = {
  async turn(game, me, options): Promise<Turn> {
    if (on('auto')) return robot.turn(game, me, options);
    const { riichi, drawn } = game.players[0]!;
    // 立直のあとは、することがなければ勝手に切る
    if (riichi && !options.tsumo && !options.ankan.length) { await wait(450); return { type: 'discard', tile: drawn! }; }
    return new Promise((answer) => {
      turn = { options, answer, riichi: false };
      skip = () => { if (turn?.answer === answer) finish(think(game, me, options)); };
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
      if (options.nine) action('九種九牌', () => finish({ type: 'nine' }), [], false);
      // 喰い替えになる牌は、切れないので暗くする
      table.dimmed = new Set(riichi ? [] : game.held(0).filter((tile) => !options.discards.includes(tile)));
      table.show(game);
      status();
    });
  },
  call(game, me, options: CallOptions): Call | Promise<Call> {
    if (on('auto')) return robot.call(game, me, options);
    if (!options.ron && on('quiet')) return { type: 'pass' };
    return new Promise((answer) => {
      const done = (call: Call) => { $('actions').replaceChildren(); note(''); table.hovered = -1; skip = () => {}; answer(call); };
      skip = () => done(respond(game, me, options));
      table.hovered = options.tile;
      table.show(game);
      const thrown = `${NAMES[options.from]}が切った ${tileName(options.tile)}`;
      note(on('advice') ? `${thrown}　AI なら、${advise(respond(game, 0, options))}` : thrown);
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
  const kinds = game.indicators.map((tile) => doraOf(kindOf(tile)));
  $('doras').replaceChildren(label, ...kinds.map((kind) => small(table.art, kind * 4 + 1)));
  $('doras').setAttribute('role', 'img');
  $('doras').setAttribute('aria-label', `ドラ ${kinds.map(nameOf).join(' ')}`);
}

function meldTiles(meld: Meld, seat: number): HTMLElement[] {
  const { type, called } = meld;
  const { row, added } = lay(meld, seat);
  const gap = document.createElement('span');
  gap.className = 'gap';
  return [gap, ...row.flatMap((tile, i) => {
    const one = small(table.art, tile, tile === called);
    if (type === 'ankan' && (i === 0 || i === 3)) one.style.filter = 'sepia(1) saturate(4) brightness(.8)';
    return tile === called && added >= 0 ? [one, small(table.art, added, true)] : [one];
  })];
}
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString()}`;

function showResult(game: Game, result: Result): Promise<void> {
  const [first] = result.winners;
  $('title').textContent = first ? result.winners.map(({ player }) => NAMES[player]).join('と') + `の${result.title}${result.from === null ? '' : `（${NAMES[result.from]}から）`}` : result.title;
  $('detail').replaceChildren(...result.winners.map(({ player, hand, melds, tile, score, points, liable }) => {
    const box = document.createElement('div');
    box.className = 'win';
    if (result.winners.length > 1) { const who = document.createElement('p'); who.textContent = NAMES[player]!; box.append(who); }
    const row = document.createElement('div');
    row.className = 'tiles';
    row.setAttribute('role', 'img');
    row.setAttribute('aria-label', `${hand.map(tileName).join(' ')}、あがり牌 ${tileName(tile)}`);
    const gap = document.createElement('span');
    gap.className = 'gap';
    row.append(...hand.map((t) => small(table.art, t)), gap, small(table.art, tile), ...melds.flatMap((meld) => meldTiles(meld, player)));
    const list = document.createElement('ul');
    list.className = 'yaku';
    list.append(...score.yaku.map(({ name, han }) => { const line = document.createElement('li'); const right = document.createElement('span'); right.textContent = score.yakuman ? '役満' : `${han} 翻`; line.append(name, right); return line; }));
    const total = document.createElement('p');
    total.className = 'total';
    total.textContent = `${score.yakuman ? '' : `${score.fu} 符 ${score.han} 翻　`}${score.title ? `${score.title}　` : ''}${points.toLocaleString()} 点${liable === undefined ? '' : `（包: ${NAMES[liable]}）`}`;
    box.append(row, list, total);
    const shown = document.createElement('div');
    shown.className = 'pair';
    const kinds = game.indicators.map((t) => doraOf(kindOf(t)) * 4 + 1);
    shown.append('ドラ', ...kinds.map((t) => small(table.art, t)));
    if (game.players[player]!.riichi) shown.append('　裏ドラ', ...game.under.map((t) => small(table.art, doraOf(kindOf(t)) * 4 + 1)));
    box.append(shown);
    return box;
  }));
  if (!first && !result.aborted) { const line = document.createElement('p'); const ready = NAMES.filter((_, i) => result.tenpai[i]); line.textContent = ready.length ? `テンパイ: ${ready.join('、')}` : '全員ノーテンです。'; $('detail').append(line); }
  const now = game.scores.map((score, i) => score + result.deltas[i]!);
  rank(now, result.deltas, game);
  return ask('次へ');
}
function rank(scores: number[], deltas: number[] | null, game: Game) {
  const order = [0, 1, 2, 3].sort((a, b) => deltas ? a - b : scores[b]! - scores[a]! || a - b);
  const last = finals(scores);
  $('points').replaceChildren(...order.map((seat, place) => {
    const row = document.createElement('tr');
    if (!seat) row.className = 'me';
    const cells = [deltas ? `${WINDS[game.windOf(seat)]} ${NAMES[seat]}` : `${place + 1} 位 ${NAMES[seat]}`, scores[seat]!.toLocaleString(), deltas ? (deltas[seat] ? signed(deltas[seat]!) : '') : signed(last[seat]!)];
    for (const [i, text] of cells.entries()) { const cell = document.createElement('td'); cell.textContent = text; if (i === 2) cell.className = text.startsWith('+') ? 'plus' : 'minus'; row.append(cell); }
    return row;
  }));
}
function ask(label: string): Promise<void> {
  $('go').textContent = label;
  $('result').hidden = false;
  $('go').focus({ preventScroll: true });
  return new Promise((resolve) => {
    const go = () => { $('result').hidden = true; skip = () => {}; resolve(); };
    let timer = 0;
    $('go').onclick = () => { clearTimeout(timer); go(); };
    // 全自動なら、読めるくらい待って進む。途中で切ったら、進まない
    skip = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (on('auto')) go(); }, on('fast') ? 1500 : fever.on ? 3000 : 5000); };
    if (on('auto')) skip();
  });
}

async function tell(event: Happening) {
  const now = game!;
  if (fever.on && await cheer(now, event)) return;
  if (event.type === 'deal') { $('doras').replaceChildren(); clack(1.4); await table.wash(now, wait); doras(now); table.show(now); await wait(900); } else if (event.type === 'draw') { table.show(now); await wait(event.player ? 260 : 180); } else if (event.type === 'discard') {
    table.show(now);
    setTimeout(() => clack(), on('fast') ? 40 : 130);
    status();
    await wait(event.player ? 420 : 260);
  } else if (event.type === 'say') { say(event.player, event.word); await wait(650); } else if (event.type === 'meld') { table.show(now); clack(1.4); await wait(350); } else if (event.type === 'riichi') table.show(now);
  else if (event.type === 'dora') { doras(now); table.show(now); await wait(400); } else if (event.type === 'result') {
    note('');
    table.show(now, event.result);
    await wait(1200);
    await showResult(now, event.result);
  }
}

/** 派手にするときの進め方。ふつうの進め方でよければ、false を返す */
async function cheer(now: Game, event: Happening): Promise<boolean> {
  if (event.type === 'deal') {
    $('doras').replaceChildren();
    await Promise.all([table.wash(now, wait), fever.deal(`${WINDS[now.roundWind]}${now.round % 4 + 1}局`, now.honba)]);
    doras(now);
    table.show(now);
    await wait(700);
  } else if (event.type === 'draw') {
    table.show(now);
    if (now.players[event.player]!.riichi) await fever.tense(event.player);
    if (!event.player) fever.hope(shanten(countKinds(now.held(0)), now.players[0]!.melds.length));
    await wait(130);
  } else if (event.type === 'discard') {
    table.show(now);
    clack(1.5);
    fever.discard(event.player, event.tile);
    status();
    await wait(210);
  } else if (event.type === 'say') {
    // あがりの掛け声は、役といっしょに出す
    if (event.word === 'ツモ' || event.word === 'ロン') return true;
    if (event.word === '立直') await fever.riichi(event.player, NAMES[event.player]!); else await fever.call(event.player, event.word);
  } else if (event.type === 'result') {
    note('');
    table.show(now, event.result);
    if (event.result.winners.length) await fever.win(event.result, NAMES); else await fever.nothing(event.result.title);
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

async function play() {
  const random = dice();
  for (;;) {
    const winds = document.querySelector<HTMLInputElement>('input[name=winds]:checked')?.value === '2' ? 2 : 1;
    helped = on('auto');
    game = new Game([human, robot, robot, robot], tell, random, winds);
    party();
    await game.play();
    if (fever.on) await fever.end(NAMES[game.scores.indexOf(Math.max(...game.scores))]!);
    $('title').textContent = '終わりました';
    const past = document.createElement('p');
    past.textContent = helped ? '全自動で打ったので、成績には入れません。' : summary(keep({ place: placeOf(game.scores), score: game.scores[0]!, winds }));
    $('detail').replaceChildren(past);
    rank(game.scores, null, game);
    await ask('もう一度');
  }
}
if (canDraw && load().length) {
  $('record').hidden = false;
  $('record').querySelector('span')!.textContent = summary(load());
  // まちがえて押しても消えないように、2 回目で消す
  $('forget').onclick = () => { if ($('forget').textContent === '本当に消す') { forget(); $('record').hidden = true; } else $('forget').textContent = '本当に消す'; };
}
if (canDraw) $('watch').onclick = () => { if (!on('auto')) $('auto').click(); $('begin').click(); };
if (canDraw) $('begin').onclick = () => {
  $('start').hidden = true;
  try { speaker ??= new AudioContext(); } catch { /* 音が出せなくても遊べる */ }
  void play();
};
