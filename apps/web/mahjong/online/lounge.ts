// 遠隔対戦。合言葉を入れて、待ち合わせて、遠くの卓を見せる。卓を動かす人が抜けたら、引き継ぐ。
import { robot } from '../ai.ts';
import { fit, gather, rules, seats, switches } from '../choices.ts';
import { canDraw, desk, doras, fever, PLACES, table } from '../desk.ts';
import { archive, fresh, type Match, readHand, turned } from '../kifu.ts';
import { dice, finale, invite, match, oust, OUSTED, run, stint } from '../match.ts';
import { party, patient, permit, status } from '../me.ts';
import { $, icon, text } from '../page.ts';
import type { Rules } from '../rules.ts';
import { label, PERSON, ROBOT } from '../tags.ts';
import { tell } from '../tell.ts';
import { mute, warm } from '../voice.ts';
import { type Item, nameFor, type News, Room } from './room.ts';
import { anyWord, LONGEST, SHORTEST, tidy, whoami } from './secret.ts';
import { Mirror } from './view.ts';

/** 席につく人が変わった。you は、自分が何番の席か */
function seat(names: readonly (string | null)[], gone: readonly boolean[], you: number) {
  const at = (i: number) => (i + you) % names.length;
  const places = PLACES[names.length === 3 ? 3 : 4];
  desk.names = names.map((_, i) => i ? names[at(i)] ?? places[i]! : places[0]);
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
  desk.room!.agree(rules(), house.find(({ value }) => value === 'ai')!.checked);
  permit();
};
const view = (name: 'solo' | 'door' | 'lobby') => { for (const one of ['solo', 'door', 'lobby']) $(one).hidden = one !== name; gather(); if (name !== 'solo') $('record').hidden = true; $('start').hidden = false; };
const state = (text: string) => { $('state').textContent = text; };
const field = (id: string) => $<HTMLInputElement>(id);
/** 対局が始まったあとで部屋がなくなったら、はじめから */
function over(why: string) {
  desk.room?.leave();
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
/** 友だちとの対局の、新しい記録 */
const shared = ({ seats, winds, rules, spin }: Mirror, names: (string | null)[]) => fresh({ seats, winds, rules, spin, who: Array.from({ length: seats }, () => 'robot'), names, helped: desk.helped, auto: false });
function jot(now: Mirror, packed: unknown) {
  try {
    const hand = turned(readHand(packed, now.seats), you);
    notes ??= shared(now, now.scores.map((_, i) => names[(i + you) % names.length] ?? null));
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
    posted(desk.room!);
    if (item.playing) return;
    // 切れているあいだに、対局が終わっていた
    if (far) { if (asking) { desk.skip(); await asking; asking = null; } far = null; file(); lounge(); }
    state('始まるのを、待っています');
    return;
  }
  // 次のことが起きたなら、聞かれていたことは、もう終わっている
  if (asking) { desk.skip(); await asking; asking = null; }
  // 終局をもう見た人には、2 度は見せない
  if (item.kind === 'drop' || (!far && item.kind === 'event' && item.event.type === 'end')) return;
  far ??= new Mirror(item.kind === 'ask' ? 4 : item.view.scores.length, (a, b) => table.swap(a, b));
  desk.game = far;
  if (item.kind === 'ask') {
    const ask = far.asked(item.ask);
    const [mine, from] = [far, desk.room!];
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
  return running = work().then(() => { if (mine !== stint) return; desk.room!.finish(); lounge(); }, (error: unknown) => { if (error !== OUSTED) throw error; });
}
/** いなくなった人から、卓を引き継ぐ。見えない牌は誰も知らないので、その局は配り直す */
async function inherit() {
  if (asking) { desk.skip(); await asking; asking = null; }
  const [last, log] = [far, notes];
  far = notes = null;
  desk.miai = null;
  $('open').hidden = false;
  posted(desk.room!);
  if (desk.room!.role !== 'host') return;
  // 引き継いだ対局は待たない。待つと、もう 1 度引き継がれたときに、届いたものを見せられない
  if (last?.mark && !last.mark.over) again();
  void lead(async () => { if (last?.mark) await run(Array.from({ length: last.seats - 1 }, () => robot), dice(), last.winds, last.rules, last.spin, log ?? shared(last, [...desk.room!.names]), last.mark); }).catch((error: unknown) => { console.warn(error); over('卓を読めませんでした'); });
}
/** 対局と対局のあいだの、待ち合わせ */
function lounge() { mute(); fever.on = false; view('lobby'); }

function news(one: News) {
  if (one.type === 'item') {
    desk.behind++;
    shown = shown.then(() => follow(one.item)).catch((error: unknown) => { console.warn(error); over('卓を読めませんでした'); }).finally(() => { desk.behind--; });
  } else if (one.type === 'members') seat(one.names, one.gone, 0);
  else if (one.type === 'host') { $('open').hidden = false; posted(desk.room!); state(''); }
  else if (one.type === 'guest') { $('open').hidden = true; posted(desk.room!); desk.miai = null; }
  else if (one.type === 'seek') { $('open').hidden = true; posted(desk.room!); state('部屋をさがしています'); }
  else if (one.type === 'heir') shown = shown.then(inherit);
  else if (one.type === 'ousted') {
    oust();
    $('open').hidden = true;
    desk.skip();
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
  desk.room = await Room.enter(word, name, await whoami(shelf), seats(), news);
  desk.room.agree(rules(), false);
  posted(desk.room);
  const mine = desk.room;
  setTimeout(() => { if (desk.room === mine && !mine.up) state('中継につながりません。しばらく待つか、時間をおいて試してください'); }, 15_000);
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
  $('leave').onclick = () => { desk.room?.leave(); location.reload(); };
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
    // 人の座らない席の AI だけを読み込むので、先に席を決める
    desk.room!.draw();
    await invite();
    // 読み込んでいるあいだに、ほかの人の卓についたなら、始めない
    if (desk.room!.role !== 'host') return;
    $('start').hidden = true;
    desk.room!.start();
    await lead(() => match(dice()));
  };
  window.addEventListener('pagehide', () => desk.room?.leave());
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted && desk.room) location.reload(); });
  if (invited) knock(invited.slice(0, LONGEST));
}
