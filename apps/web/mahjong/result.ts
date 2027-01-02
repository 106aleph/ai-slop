// 局の結果と、終局の順位を見せる板。板を閉じたあとの、卓の上の点の動きも。
import { desk, fever, pace, solid, table, tileName, wait } from './desk.ts';
import { tierOf } from './fever.ts';
import type { Game, Result } from './game.ts';
import { $, calm, on, text } from './page.ts';
import { endOf, FRONT, LAND, PAY } from './payout.ts';
import { span } from './props.ts';
import { finals, rankOf } from './score.ts';
import { doraOf, kindOf, lay, type Meld, type Seats } from './tiles.ts';
import { clack, loud, song } from './voice.ts';

function meldTiles(meld: Meld, seat: number, seats: Seats): HTMLElement[] {
  const { type, called } = meld;
  const { row, added } = lay(meld, seat, seats);
  const gap = document.createElement('span');
  gap.className = 'gap';
  return [gap, ...row.flatMap((tile, i) => {
    const one = solid(tile, tile === called ? 'side' : type === 'ankan' && (i === 0 || i === 3) ? 'back' : 'up');
    return tile === called && added >= 0 ? [one, solid(added, 'side')] : [one];
  })];
}
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString()}`;

/** 役の一覧の 1 行。「翻」は、合計のところに 1 回だけ書いて、あとは読み上げのためだけに残す */
const yakuRow = (name: string, han: number) => { const line = document.createElement('li'); line.append(name); if (han) { const right = text('span', '', String(han)); right.append(text('small', 'hush', ' 翻')); line.append(right); } return line; };
/**
 * 1 局の結果。字の大きさは 3 段だけで、いちばん大きいのは、1 つの画面に 1 つ。あがりなら点、対局の終わりなら自分の順位。
 * 流局は、開けた手がいちばん目立つ。全員の点は、流局と対局の終わりで、同じ並べ方にする。あがりでは、板を閉じたあとに卓の上で見せる
 */
export function showResult(game: Game, result: Result): Promise<void> {
  const [first] = result.winners;
  const title = $('title');
  // あがりの見出しは、読み上げのためだけ。目で見る人には、名前と点の動きで分かる
  title.className = first ? 'hush' : 'head';
  title.textContent = first ? result.winners.map(({ player }) => desk.names[player]).join('と') + `の${result.title}${result.from === null ? '' : `（${desk.names[result.from]}から）`}` : result.title;
  $('result').className = `sheet ${result.winners.length > 1 ? 'many' : first ? 'one' : 'none'}`;
  // リーチ棒は、場からもらう
  const pot = result.deltas.reduce((sum, change) => sum + change, 0);
  $('detail').replaceChildren(...result.winners.map(({ player, hand, melds, tile, score, points, liable }, i) => {
    const box = document.createElement('div');
    box.className = 'win';
    const total = text('p', 'total', '');
    if (score.title) total.append(text('b', '', score.title));
    total.append(text('span', '', points.toLocaleString()));
    const notes = [score.yakuman ? '' : `${score.han} 翻 ${score.fu} 符`, liable === undefined ? '' : `包 ${desk.names[liable]}`, pot && !i ? `供託 ${pot.toLocaleString()}` : ''].filter(Boolean);
    const list = document.createElement('ul');
    list.className = score.yaku.length > 1 ? 'yaku two' : 'yaku';
    list.append(...score.yaku.map(({ name, han }) => yakuRow(name, score.yakuman ? 0 : han)));
    box.append(text('p', 'head', `${desk.names[player]} ${result.from === null ? 'ツモ' : 'ロン'}`), total, text('p', 'notes', notes.join('　')), handRow(hand, melds, player, game, tile), doraRow(game, score.yaku.some(({ name }) => name.endsWith('立直'))), list);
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
  else if (on('sound')) song(first ? Math.max(...result.winners.map(({ score }) => tierOf(score))) : -1);
  return done.then(() => { if (counts) fever.rest(); return first ? transfer(game, result) : undefined; });
}
/** ドラと裏ドラ。裏ドラは、ここでしか見られない */
function doraRow(game: Game, lucky: boolean) {
  const row = text('p', 'notes luck', '');
  for (const [name, signs] of [['ドラ', game.indicators], ['裏ドラ', lucky && game.rules.lucky ? game.under : []]] as const) if (signs.length) row.append(text('span', '', name), ...signs.map((tile) => solid(doraOf(kindOf(tile), game.seats) * 4 + 1)));
  return row;
}
/** あがりの点の動き。卓に戻って、それぞれの席の前で、持ち点が動いて、順位が入れ替わる。押せば、すぐ次へ進む */
async function transfer(game: Game, { deltas, flows, winners }: Result) {
  const box = $('moves');
  const before = [...game.scores];
  const after = before.map((score, seat) => score + deltas[seat]!);
  const [was, now] = [rankOf(before, game.spin), rankOf(after, game.spin)];
  const tags = before.map((_, seat) => {
    const tag = text('div', deltas[seat] ? 'lit' : '', '');
    // 真ん中は、点棒の通り道。席の名札は、外へ寄せる
    const { x, y } = table.front(seat, FRONT);
    tag.style.left = `clamp(62px, ${x}px, 100% - 62px)`;
    tag.style.top = `${y}px`;
    const who = text('div', 'who', '');
    who.append(text('b', '', ''), text('span', 'name', desk.names[seat]!));
    tag.append(who, text('span', 'score', ''), text('span', 'change', deltas[seat] ? signed(deltas[seat]!) : ''));
    return tag;
  });
  const paint = ([paid, got]: readonly [number, number], places: readonly number[]) => { for (const [seat, tag] of tags.entries()) { const part = deltas[seat]! < 0 ? paid : got; tag.querySelector('b')!.textContent = `${places.indexOf(seat) + 1}位`; tag.querySelector('.score')!.textContent = (part < 1 ? Math.round((before[seat]! + deltas[seat]! * part) / 100) * 100 : after[seat]!).toLocaleString(); } };
  let over = false;
  const stop = () => { over = true; };
  box.replaceChildren(...tags);
  box.hidden = false;
  box.addEventListener('click', stop);
  window.addEventListener('keydown', stop);
  const top = Math.max(...winners.map(({ score }) => tierOf(score)));
  const pot = deltas.reduce((sum, change) => sum + change, 0);
  // 点棒が、払う席から飛んで、もらう席に着く。数字は、出た席から減って、着いた席から増える。お釣りがあれば、それが返るまで
  const moves = [...flows, ...(pot > 0 ? [{ from: null, to: winners[0]!.player, points: pot }] : [])];
  const end = endOf(moves);
  const clean = fever.pay(moves, top);
  let t = 0;
  /** 始まってから、秒のところまで待つ。間に合わないコマがあっても、点棒とずれない */
  const until = async (end: number, draw = () => {}) => { for (let last = performance.now(); t < end && !over;) { draw(); await wait(Math.min(30, Math.max(4, (end - t) * 1000))); const now = performance.now(); t += ((now - last) / 1000) * pace(); last = now; } };
  if (!calm()) {
    let ticks = 0;
    await until(end, () => {
      paint([span(t, PAY.leave, end), span(t, LAND.from, end)], was);
      if (t > LAND.from + ticks * 0.08) { loud()?.fx('数える', 0.2, undefined, { way: Math.min(5, ticks) }); ticks++; }
    });
  }
  paint([1, 1], now);
  for (const [seat, tag] of tags.entries()) { tag.classList.toggle('moved', was.indexOf(seat) !== now.indexOf(seat)); tag.classList.toggle('up', was.indexOf(seat) > now.indexOf(seat)); }
  if (!over) clack(0.9);
  await until(calm() ? 1.5 : PAY.done);
  clean();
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
  row.append(...hand.map((tile) => solid(tile)), ...(won === null ? [] : [gap, solid(won)]), ...called);
  // 全部が 1 段に入る大きさにする。鳴いた牌の横向きと、すき間の分も数える
  row.style.setProperty('--wide', String([...row.children].reduce((sum, one) => sum + (one.className === 'gap' ? 0.5 : one.classList.contains('side') ? 1.4 : 1), 0)));
  return row;
}
/** 全員の点。局の終わりは自分から席の順に、対局の終わりは順位の順に並べる。動きのあった人だけを明るくする */
export function rank(scores: number[], deltas: number[] | null, game: Game, open: readonly (HTMLElement | null)[] = []) {
  const order = deltas ? [...scores.keys()] : game.ranking();
  const last = finals(scores);
  $('points').className = deltas ? '' : 'places';
  if (!deltas) $('result').className = 'sheet end';
  $('points').replaceChildren(...order.map((seat, place) => {
    const row = document.createElement('tr');
    const change = deltas ? deltas[seat]! : last[seat]!;
    row.className = (deltas ? open.length ? open[seat] : change : !seat) ? 'lit' : '';
    row.append(...(deltas ? [] : [text('th', '', String(place + 1))]), text('td', 'name', desk.names[seat]!), text('td', 'score', scores[seat]!.toLocaleString()), text('td', 'change', change || !deltas ? signed(change) : ''));
    if (open[seat]) { const cell = text('td', 'open', ''); cell.append(open[seat]!); row.append(cell); }
    return row;
  }));
}
export function ask(label: string): Promise<void> {
  $('go').textContent = label;
  $('result').hidden = false;
  $('go').focus({ preventScroll: true });
  return new Promise((resolve) => {
    let timer = 0;
    const go = () => { clearTimeout(timer); $('go').classList.remove('count'); $('result').hidden = true; desk.skip = () => {}; resolve(); };
    $('go').onclick = go;
    // 全自動なら、読めるくらい待って進む。ボタンの色が、残りの時間を見せる。途中で切ったら、進まない
    desk.skip = () => {
      const ms = on('fast') ? 1500 : 4500;
      clearTimeout(timer);
      $('go').style.setProperty('--time', `${ms}ms`);
      $('go').classList.add('count');
      timer = window.setTimeout(() => { if (on('auto')) go(); else $('go').classList.remove('count'); }, ms);
    };
    if (on('auto')) desk.skip();
    // 遠隔対戦では、1 人が見ているあいだ、みんなを待たせない
    else if (desk.room) { $('go').style.setProperty('--time', '20000ms'); $('go').classList.add('count'); timer = window.setTimeout(go, 20_000); }
  });
}
