// 麻雀の部屋。牌譜と、始まりの画面のボタンをつなぐ。
import { offer, recall } from './choices.ts';
import { canDraw, desk, doras, fever, PLACES, small, table } from './desk.ts';
import type { Match } from './kifu.ts';
import { invite, minds, play } from './match.ts';
import { status } from './me.ts';
import { Miai } from './miai/client.ts';
import { unpai } from './miai/mjai.ts';
import { $, note, on, text } from './page.ts';
import { label } from './tags.ts';
import { Viewer } from './viewer.ts';
import { warm } from './voice.ts';
import './online/lounge.ts';
import './style.css';

/** 牌譜。見ているあいだは、もとの卓と画面をよけておく */
const viewer = canDraw ? new Viewer({
  places: PLACES,
  enter(viewing) { document.body.classList.toggle('viewing', viewing); table.spare = viewing ? (innerWidth < 620 ? 112 : 60) : 0; if (!viewing) { table.peek = false; table.tip = -1; $('waits').hidden = true; } },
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
  tags(names, pick) { label(names.map((name) => ({ name, gone: false })), pick); },
  show(mirror, result, last, jump) { desk.game = mirror; table.tip = last; table.show(mirror, result, jump); doras(mirror); status(); note(''); if (result) $('waits').hidden = true; },
}) : null!;
async function look(sheet: HTMLElement) {
  const [old, sign] = [desk.game, [...$('tags').childNodes]];
  sheet.hidden = true;
  // 全自動のままだと、見ているあいだに、次の対局が始まる
  if (on('auto')) $('auto').click();
  const fires = fever.on;
  fever.on = false;
  await viewer.open();
  desk.game = old;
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

if (canDraw) {
  $('watch').onclick = () => { if (!on('auto')) $('auto').click(); $('begin').click(); };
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
