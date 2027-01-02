// 卓で起きたことを、順に見せる。派手にするか、ふつうに見せるかも、ここで分かれる。
import { desk, doras, fever, table, wait } from './desk.ts';
import { tierOf } from './fever.ts';
import type { Game, Happening } from './game.ts';
import { status } from './me.ts';
import { $, note, on } from './page.ts';
import { showResult } from './result.ts';
import { WINDS } from './tiles.ts';
import { clack, loud, song } from './voice.ts';

/** 声を、その席の前に出す */
function say(seat: number, word: string) {
  const one = document.createElement('b');
  one.textContent = word;
  const { x, y } = table.front(seat);
  one.style.left = `${Math.min($('stage').clientWidth - 90, Math.max(90, x))}px`;
  one.style.top = `${y}px`;
  $('says').append(one);
  setTimeout(() => one.remove(), on('fast') ? 500 : 1100);
}

/** 起きたことを 1 つ見せる。見せ終わるまで待つ */
export async function tell(event: Happening) {
  const now = desk.game!;
  desk.miai?.note(now, event);
  // 次の局の手は、まだ見ていない。ツモ切りは、持ち越さない
  if (event.type === 'deal') $('toss').setAttribute('aria-pressed', 'false');
  if (fever.on && await cheer(now, event)) return;
  if (event.type === 'deal') { song(null); $('doras').replaceChildren(); loud()?.shuffle(); await table.wash(now, wait); doras(now); table.show(now); await wait(900); } else if (event.type === 'draw') { table.show(now); await wait(event.player ? 260 : 180); } else if (event.type === 'discard') {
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
export function mind(event: Happening) {
  if (event.type === 'discard') desk.last = { player: event.player, tile: event.tile };
  else if (event.type === 'meld' && /^(an|ka)kan$/.test(event.meld.type)) desk.last = { player: event.player, tile: event.meld.tiles.at(-1)! };
}
/** 打ちかけの局の、途中から見る。もう知らせたことは、くり返さない */
export function catchUp(now: Game) {
  fever.join(now.players.filter(({ riichi }) => riichi).length);
  const sure = now.promised(0);
  [ready, told] = [now.waitsOf(0).length > 0, sure?.title ? sure.basic : 0];
}
/** 派手にするときの進め方。ふつうの進め方でよければ、false を返す */
async function cheer(now: Game, event: Happening): Promise<boolean> {
  mind(event);
  if (event.type === 'deal') {
    ready = false;
    told = 0;
    song(null);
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
    if (event.word === '立直') await fever.riichi(event.player, desk.names[event.player]!); else await fever.call(event.player, event.word);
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
    } else await fever.nothing(event.result.title, event.result.title === '三家和' ? { players: now.players.flatMap((_, seat) => seat === desk.last.player ? [] : [seat]), tile: desk.last.tile } : undefined, event.result.deltas.indexOf(Math.max(...event.result.deltas)));
    await showResult(now, event.result);
  } else return false;
  return true;
}
