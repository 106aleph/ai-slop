// 始まりの画面で選ぶこと。人数、長さ、ルール、相手と、成績、打ちかけの対局。
import { canDraw, desk, type Style } from './desk.ts';
import { archived, type Match, paused } from './kifu.ts';
import { $, on, text } from './page.ts';
import { detail, forget, load, only, summary } from './record.ts';
import { miaiKnows, readRules, type Rules } from './rules.ts';
import { type Seats, WINDS } from './tiles.ts';

/** 何人で打つか */
export const seats = (): Seats => document.querySelector<HTMLInputElement>('input[name=seats]:checked')!.value === '3' ? 3 : 4;
/** 選んだルール */
export const switches = [...document.querySelectorAll<HTMLInputElement>('input[name=rules]')];
export const rules = (): Rules => readRules(Object.fromEntries(switches.map(({ value, checked }) => [value, checked])))!;
const chosen = (side: number) => document.querySelector<HTMLInputElement>(`input[name=rival${side}]:checked`)!.value as Style;
/** 席ごとの AI。Miai なら打ち方、軽い AI なら robot。0 番は自分の席 */
export const rivals = (): Style[] => [chosen(0), ...(seats() === 3 ? [1, 3] : [1, 2, 3]).map((side, i) => desk.room?.names[i + 1] ? 'robot' : chosen(side))];
/** 自分の席の AI を、自分で選んだか */
export let picked = false;
/** 打ちかけの対局があれば、いちばん上に出す */
export function offer() {
  const match = paused();
  const mark = match?.next ?? match?.hands.at(-1)?.mark;
  $('resume').hidden = !mark;
  $('begin').classList.toggle('plain', Boolean(mark));
  if (match && mark) $('resume').querySelector('small')!.textContent = mark.over ? '終局' : `${WINDS[Math.floor(mark.round / match.seats)]}${mark.round % match.seats + 1}局`;
  return match;
}
/** 始まりの画面を、打ちかけの対局と同じ選び方にする */
export function recall({ seats, winds, rules, who, auto }: Match) {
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
export function fit() {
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
export function gather() {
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
