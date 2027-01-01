// 席替えの画面。だれをどこに座らせるかは、PureScript が考える
import { broken, clash, solve } from '../_build/Seki/index.js';

const $ = (id) => document.getElementById(id); const calm = matchMedia('(prefers-reduced-motion: reduce)'); const BUDGET = 20000;
// 番号は、Seki.purs の Kind と同じ
const KINDS = [['と離す', (a, b) => `${a}と${b}は、離す`], ['ととなり', (a, b) => `${a}と${b}は、となり`], ['より後ろ', (a, b) => `${a}は、${b}より後ろ`], ['と遠く', (a, b) => `${a}と${b}は、ずっと遠く`], ['は窓ぎわ', (a) => `${a}は、窓ぎわ`], ['はいちばん前', (a) => `${a}は、いちばん前`], ['はドアの近く', (a) => `${a}は、ドアの近く`]];
const SAMPLES = {
  会社: { wide: 4, deep: 4, names: ['部長', '課長', '佐藤', '鈴木', '田中', '高橋', '新人', '犬', '猫', 'プリンター', '植木', '経理', '総務', '営業'], wishes: [[0, '佐藤', '部長'], [0, '犬', '猫'], [1, '新人', '課長'], [4, '植木'], [6, '営業'], [3, 'プリンター', '部長'], [2, '鈴木', '部長']] },
  学級: { wide: 6, deep: 5, names: ['青木', '石川', '上田', '遠藤', '岡田', '加藤', '木村', '工藤', '小林', '斉藤', '清水', '鈴木', '関', '田中', '千葉', '土屋', '寺田', '中村', '西村', '野口', '橋本', '林', '平野', '福田', '松本', '三浦', '森', '山口', '吉田', '渡辺'], wishes: [[5, '青木'], [5, '野口'], [0, '石川', '森'], [0, '森', '山口'], [0, '石川', '山口'], [1, '中村', '西村'], [4, '関'], [3, '千葉', '土屋'], [2, '林', '青木']] },
  かなわない会議: { wide: 3, deep: 3, names: ['部長', '佐藤', '鈴木', '田中', '犬', '猫', '新人'], wishes: [[5, '部長'], [1, '佐藤', '鈴木'], [2, '部長', '新人'], [0, '犬', '猫'], [4, '田中']] },
};
const room = { wide: 4, deep: 4 }; let names = []; let wishes = []; let seats = []; let bad = new Set(); let held = -1; const faces = [];
const places = () => room.wide * room.deep; const say = (text) => { $('said').textContent = text; };
const shuffle = (list) => { for (let k = list.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [list[k], list[j]] = [list[j], list[k]]; } return list; };

// 顔。名前が同じなら、いつも同じ顔
function face(name) {
  let n = 7; for (const letter of name) n = (n * 31 + letter.codePointAt(0)) % 99991; const of = (list, k) => list[Math.floor(n / k) % list.length];
  const cloth = of(['#d9363e', '#1f6fb5', '#2d8a5f', '#e0a91f', '#7a4fc4', '#3b4660', '#c75b8a'], 1); const hair = of(['#1b2230', '#3a2a22', '#6b4a2c', '#8b8f98'], 7); const skin = of(['#f6d2ae', '#eec096', '#d9a273'], 3);
  const eyes = (y = 29, d = 7) => `<path d="M${32 - d} ${y}v4M${32 + d} ${y}v4" stroke-width="4"/>`;
  const body = `<path d="M12 64q2-18 20-18t20 18z" fill="${cloth}"/>`;
  const own = {
    犬: '<path d="M14 64q2-16 18-16t18 16z" fill="#b87842"/><circle cx="32" cy="30" r="17" fill="#d9a05b"/><path d="M17 18q-10 2-7 18 8 0 10-10zM47 18q10 2 7 18-8 0-10-10z" fill="#8a5a2b"/><path d="M28 36h8l-4 5z" fill="#1b2230"/>' + eyes(26),
    猫: '<path d="M14 64q2-16 18-16t18 16z" fill="#8d939e"/><path d="M16 30L15 10l11 6h12l11-6-1 20q-2 16-16 16T16 30z" fill="#a9afb9"/><path d="M8 32l9 2M8 40l9-2M56 32l-9 2M56 40l-9-2M29 36h6l-3 3z" fill="#1b2230"/>' + eyes(25),
    プリンター: '<path d="M18 8h28v18H18z" fill="#fff"/><path d="M8 24h48v24H8z" fill="#c9d0d8"/><path d="M17 40h30v20H17z" fill="#fff"/><path d="M23 47h18M23 53h12"/><circle cx="48" cy="31" r="3" fill="#d9363e"/>',
    植木: '<path d="M20 44h24l-4 20H24z" fill="#c8683c"/><path d="M32 44V22M32 34Q12 34 12 16q18 0 20 18zM32 28Q52 28 52 8 34 10 32 28z" fill="#4fa36a"/>',
  }[name];
  const style = Math.floor(n / 11) % 5;
  const cut = [`<path d="M14 30Q12 8 32 8t18 22q-6-10-18-10T14 30z" fill="${hair}"/>`, `<path d="M14 46Q8 8 32 8t18 38l-5-2q4-16-3-22-12 4-20 0-7 6-3 22z" fill="${hair}"/>`, `<path d="M15 26Q16 10 32 10t17 16l-6-6-5 4-6-5-6 5-5-4z" fill="${hair}"/>`, `<path d="M14 28Q10 6 36 8q16 2 14 20-10-2-14-10-8 9-22 10z" fill="${hair}"/>`, `<circle cx="32" cy="8" r="7" fill="${hair}"/><path d="M14 29Q14 10 32 10t18 19q-9-9-18-9t-18 9z" fill="${hair}"/>`][style];
  const glasses = Math.floor(n / 101) % 4 === 0 ? '<path d="M18 27h11v9H18zM35 27h11v9H35zM29 30h6" fill="none" stroke-width="2"/>' : '';
  return `<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="#1b2230" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${own ?? `${body}<circle cx="32" cy="30" r="17" fill="${skin}"/>${cut}${eyes()}<path d="M28 39q4 ${n % 2 ? 3 : -1} 8 0"/>${glasses}`}</svg>`;
}
const spot = (seat) => [(seat % room.wide + 0.5) / room.wide, (Math.floor(seat / room.wide) + 0.5) / room.deep];
function move(one, seat) { const [x, y] = spot(seat); one.style.left = `${7 + x * 90}%`; one.style.top = `${9 + y * 89}%`; }
const text = (wish) => KINDS[wish.kind][1](names[wish.mine], names[wish.yours]);

function show(red = broken(room)(wishes)(seats)) {
  bad = new Set(red); const sad = new Set(red.flatMap((k) => [wishes[k].mine, ...(wishes[k].kind < 4 ? [wishes[k].yours] : [])]));
  faces.forEach((one, who) => { move(one, seats[who]); one.classList.toggle('sad', sad.has(who)); one.setAttribute('aria-pressed', String(who === held)); one.ariaLabel = `${names[who]}。前から ${Math.floor(seats[who] / room.wide) + 1} 番め、窓から ${seats[who] % room.wide + 1} 番め`; });
  $('wishes').replaceChildren(...wishes.map((wish, k) => {
    const one = Object.assign(document.createElement('li'), { className: bad.has(k) ? 'bad' : '' }); const off = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', ariaLabel: `${text(wish)}、をやめる` });
    off.onclick = () => { wishes.splice(k, 1); go(); }; one.append(text(wish), off); return one;
  }));
}
function floor() {
  held = -1; for (const old of $('floor').querySelectorAll('button, .seat')) old.remove(); faces.length = 0;
  $('floor').style.setProperty('--w', room.wide); $('floor').style.aspectRatio = `${room.wide * 1.1 + 0.4} / ${room.deep * 1.15 + 0.4}`;
  for (let seat = 0; seat < places(); seat++) { const desk = Object.assign(document.createElement('span'), { className: 'seat' }); desk.ariaHidden = 'true'; move(desk, seat); $('floor').append(desk); }
  names.forEach((name, who) => {
    const one = Object.assign(document.createElement('button'), { type: 'button' }); one.innerHTML = face(name); one.append(Object.assign(document.createElement('b'), { textContent: name })); one.style.setProperty('--n', Math.min(19, 72 / [...name].length)); one.style.transitionDelay = `${who * 25}ms`;
    one.onclick = () => { if (held < 0) { held = who; $('mine').value = who; } else { if (held !== who) { [seats[held], seats[who]] = [seats[who], seats[held]]; } held = -1; } show(); if (held < 0) tell(); };
    faces.push(one); $('floor').append(one);
  });
}
function tell() { say(bad.size ? `${bad.size} つの願いが、かなっていません。` : wishes.length ? '全部の願いが、かないました。' : ''); }
function go() {
  const order = shuffle(Array.from({ length: places() }, (_, k) => k)); const { found, left } = solve(room)(wishes)(names.length)(order)(BUDGET); held = -1;
  if (found.length) { [seats] = found; seats = [...seats]; show(); tell(); return; }
  if (!left) { show(); say('考えきれませんでした。もう一度押すと、別の順番で考えます。'); return; }
  const red = clash(room)(wishes)(names.length)(order)(BUDGET); show(red);
  say(red.length === 1 ? 'この願いは、どう座ってもかないません。' : `赤い ${red.length} つは、いっしょにはかないません。どれか 1 つ、あきらめてもらってください。`);
}
function options(box, list, value) { box.replaceChildren(...list.map((label, k) => new Option(label, k))); if (value !== undefined) box.value = value; }
function set(wide, deep, list, asked = []) {
  Object.assign(room, { wide, deep }); names = list; wishes = asked; seats = shuffle(Array.from({ length: places() }, (_, k) => k)).slice(0, names.length);
  options($('mine'), names, 0); options($('yours'), names, 1); $('names').value = names.join('\n'); $('wide').value = wide; $('deep').value = deep; floor(); show(); go();
}
function sample(name) { const { wide, deep, names: list, wishes: asked } = SAMPLES[name]; set(wide, deep, [...list], asked.map(([kind, a, b]) => ({ kind, mine: list.indexOf(a), yours: list.indexOf(b ?? a) }))); }

options($('kind'), KINDS.map(([label]) => label)); for (const id of ['wide', 'deep']) $(id).replaceChildren(...[2, 3, 4, 5, 6, 7].map((n) => new Option(n, n)));
$('kind').onchange = () => { $('yours').hidden = $('kind').value > 3; };
$('form').onsubmit = (event) => {
  event.preventDefault(); const wish = { kind: Number($('kind').value), mine: Number($('mine').value), yours: Number($('yours').value) }; if (wish.kind > 3) wish.yours = wish.mine;
  if (wish.kind < 4 && wish.mine === wish.yours) { say('自分との願いは、ご自分でどうぞ。'); return; }
  if (wishes.some((one) => text(one) === text(wish))) { say('その願いは、もう聞いています。'); return; }
  if (wishes.length >= 40) { say('願いが多すぎます。'); return; } wishes.push(wish); go();
};
$('go').onclick = go;
$('set').onclick = () => {
  const list = [...new Set($('names').value.split('\n').map((name) => name.trim().slice(0, 8)).filter(Boolean))]; const [wide, deep] = [Number($('wide').value), Number($('deep').value)];
  if (!list.length) { say('だれもいません。'); return; } if (list.length > wide * deep) { say(`席が ${list.length - wide * deep} つ足りません。`); return; }
  // 名前が残っている人の願いは、そのまま引きつぐ
  const now = wishes.map((wish) => ({ kind: wish.kind, mine: list.indexOf(names[wish.mine]), yours: list.indexOf(names[wish.yours]) })).filter((wish) => wish.mine >= 0 && wish.yours >= 0); set(wide, deep, list, now);
};
$('save').onclick = () => {
  const safe = (name) => name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); const [w, h] = [room.wide * 120 + 40, room.deep * 80 + 90];
  const body = Array.from({ length: places() }, (_, seat) => { const [x, y] = [20 + seat % room.wide * 120, 70 + Math.floor(seat / room.wide) * 80]; const who = seats.indexOf(seat); return `<rect x="${x + 6}" y="${y + 6}" width="108" height="68" rx="6" fill="#fff" stroke="#1b2230" stroke-width="2"/><text x="${x + 60}" y="${y + 47}">${who < 0 ? '' : safe(names[who])}</text>`; }).join('');
  const link = document.createElement('a'); link.download = '座席表.svg'; link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="sans-serif" font-size="20" text-anchor="middle" fill="#1b2230"><rect width="100%" height="100%" fill="#fffdf6"/><rect x="${w / 2 - 90}" y="18" width="180" height="32" fill="none" stroke="#1b2230" stroke-width="2"/><text x="${w / 2}" y="41">前</text>${body}</svg>`)}`; link.click();
};
$('samples').replaceChildren(...Object.keys(SAMPLES).map((name) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name }); one.onclick = () => sample(name); return one; }));
if (calm.matches) $('floor').classList.add('calm');
sample('会社');
