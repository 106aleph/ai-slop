// 卓と、どの画面からも見る、今の対局のこと。
import { shiny, small as draw } from './art.ts';
import { Fever } from './fever.ts';
import type { Game } from './game.ts';
import { Glare } from './glare.ts';
import type { Bot } from './miai/engine.ts';
import type { Player } from './miai/mjai.ts';
import type { Room } from './online/room.ts';
import { $, calm, on } from './page.ts';
import { faceOf, STANDARD } from './rules.ts';
import { develop, solid as shot } from './photo.ts';
import { Table } from './table.ts';
import { doraOf, kindOf, nameOf, tileName as nameTile } from './tiles.ts';
import { loud } from './voice.ts';

export const PLACES = { 3: ['あなた', '下家', '上家'], 4: ['あなた', '下家', '対面', '上家'] } as const;
/** 3D が使えなければ、そう言って、始められないようにする */
export const canDraw = (() => { try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; } })();
if (!canDraw) {
  $('start').querySelector('h2')!.textContent = '卓を出せませんでした';
  const why = document.createElement('p');
  why.textContent = 'このブラウザーでは 3D の絵が使えません。ほかのブラウザーで開いてください。';
  $('start').querySelector('div')!.replaceChildren($('start').querySelector('h2')!, why);
}
export const table = canDraw ? new Table($('table'), calm()) : null!;
if (canDraw) setTimeout(() => develop(table.art), 1200);
if (canDraw && !calm()) table.glare = new Glare($('stage'));
/** 打ち方。Miai の 3 つか、軽い AI */
export type Style = Bot | 'robot';
/** 今の対局のこと。いろいろな画面から書きかえるので、1 つの箱に入れる */
export const desk: {
  game: Game | null;
  /** 席の呼び名。始めるときに、人数に合わせて決める。遠隔対戦で人がいる席は、その人の名前になる */
  names: readonly string[];
  /** 遠隔対戦の部屋。1 人で打っているときは null */
  room: Room | null;
  /** 遠くの卓から届いて、まだ見せていないものの数。たまったら、急いで追いつく */
  behind: number;
  /** Miai が打つなら、その人。軽い AI なら null */
  miai: Player | null;
  /** この対局で、自分の席の全自動と助言をする AI */
  own: Style;
  /** この対局で、1 度でも全自動にしたか */
  helped: boolean;
  /** 答えを待っているものがあれば、AI が代わりに答える */
  skip: () => void;
  /** 最後に切られた牌か、槓に足された牌。三家和で、どの牌だったかを見せる */
  last: { player: number; tile: number };
} = { game: null, names: PLACES[4], room: null, behind: 0, miai: null, own: 'B', helped: false, skip: () => {}, last: { player: 0, tile: 0 } };
/** 牌の絵と名前。赤なしの卓では、赤い 5 も、ただの 5 に見せる */
const face = (tile: number) => faceOf(tile, desk.game?.rules ?? STANDARD);
export const small = (tile: number, side = false) => draw(table.art, face(tile), side);
/** 結果の板に置く、厚みのある牌 */
export const solid = (tile: number, way?: 'up' | 'side' | 'back') => shot(table.art, face(tile), way);
export const tileName = (tile: number) => nameTile(face(tile));
/** 進む速さ。「速く」と、遠くの卓に追いつくときは、5 倍 */
export const pace = () => on('fast') || desk.behind > 6 ? 5 : 1;
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms / pace()));

/** 派手な演出。「演出」を切るまで、いつも出る */
export const fever = canDraw ? new Fever({
  host: $('stage'), front: (seat) => table.front(seat), face, perform: (name, play) => table.perform(name, play), moment: (name, cue) => table.moment(name, cue), hush: () => table.hush(), flash: (power, late) => table.glare?.flash(power, late), speed: () => on('fast') ? 5 : 1,
  still: calm(), sound: loud, wait: (ms) => wait(ms), live: () => on('show'),
}) : null!;
/** 上の帯に、ドラを出す */
export function doras(game: Game) {
  const label = document.createElement('span');
  label.textContent = 'ドラ';
  const kinds = game.indicators.map((tile) => doraOf(kindOf(tile), game.seats));
  $('doras').replaceChildren(label, ...kinds.map((kind) => shiny(small(kind * 4 + 1))));
  $('doras').setAttribute('role', 'img');
  $('doras').setAttribute('aria-label', `ドラ ${kinds.map(nameOf).join(' ')}`);
}
