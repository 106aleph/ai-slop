// 路線図と、乗り継ぎの画面。探すのは Dart（window.slopTrain）がする
const dart = window.slopTrain;
const $ = (id) => document.getElementById(id);
const S = 50;
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, set = {}, ...kids) => { const one = document.createElementNS(SVG, tag); for (const key in set) one.setAttribute(key, set[key]); one.append(...kids); return one; };
const make = (tag, set = {}, ...kids) => { const one = Object.assign(document.createElement(tag), set); one.append(...kids); return one; };
const tell = (t) => `${Math.floor(t / 60) % 24}:${String(Math.floor(t) % 60).padStart(2, '0')}`;
const pad = (t) => tell(t).padStart(5, '0');
const WHY = ['本番で試した人がいたため', '犬が再起動を押したため', '「念のため」の確認のため', '前の電車が、いい感じに止まっているため', '運転士が、仕様を読み直しているため', '原因を「たぶん」で報告したため'];

let net; let shift; let late = []; let found = []; let open = 0; let riding = null;
let from = 0; let to = 0; let mode = '出発';
const today = new Date();
let now = today.getHours() * 60 + today.getMinutes() + today.getSeconds() / 60;
if (now < 240) now += 1440;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let speed = calm ? 0 : 1;

const xy = (id) => [net.stations[id].x * S, net.stations[id].y * S];
const along = (stops, move) => stops.map((id) => { const [x, y] = xy(id); return `${x},${y + move}`; }).join(' ');

function group(box, names, now_, tap) {
  box.replaceChildren(...names.map((name) => {
    const one = make('button', { type: 'button', textContent: name });
    one.setAttribute('aria-pressed', String(name === now_));
    one.onclick = () => { for (const other of box.children) other.setAttribute('aria-pressed', String(other === one)); tap(name); };
    return one;
  }));
}

function load(text) {
  const read = JSON.parse(dart.read(text));
  $('said').textContent = read.why ?? '';
  if (read.why || read.stations.length < 2) return false;
  net = read; late = net.lines.map(() => 0); riding = null;
  // 同じ駅を通る路線は、重ならないように、少しずらして描く
  shift = net.lines.map((line, i) => net.lines.slice(0, i).filter((other) => other.stops.filter((id) => line.stops.includes(id)).length > 2).length * 15);
  const xs = net.stations.map((one) => one.x * S); const ys = net.stations.map((one) => one.y * S);
  const left = Math.min(...xs) - 80; const top = Math.min(...ys) - 70;
  $('map').setAttribute('viewBox', `${left} ${top} ${Math.max(...xs) - left + 110} ${Math.max(...ys) - top + 40}`);
  const layer = (id, ...kids) => svg('g', { id }, ...kids);
  $('map').replaceChildren(
    layer('rails', ...net.lines.map((line, i) => svg('polyline', { class: 'rail', stroke: line.color, points: along(line.stops, shift[i]) }))),
    layer('route'), layer('trains'),
    layer('stops', ...net.stations.map((one, id) => {
      const [x, y] = xy(id);
      const label = svg('text', { x, y: y - 24 }); label.textContent = one.name;
      const stop = svg('g', { class: 'stop', role: 'button', tabindex: 0, 'aria-label': one.name }, svg('circle', { class: 'hit', cx: x, cy: y - 8, r: 48 }), svg('circle', { class: 'dot', cx: x, cy: y, r: 13 }), label);
      stop.onclick = () => press(id);
      stop.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); press(id); } };
      return stop;
    })),
    layer('me', svg('path', { d: 'M-15 0 Q-15 -26 0 -26 Q15 -26 15 0 Z' }), svg('circle', { cy: -38, r: 14 })),
  );
  $('me').style.display = 'none';
  for (const box of [$('from'), $('to')]) box.replaceChildren(...net.stations.map((one, id) => make('option', { value: id, textContent: one.name })));
  $('lines').replaceChildren(...net.lines.map((line, i) => {
    const one = make('button', { type: 'button', title: '押すと、遅れる' }, make('i'), line.name);
    one.style.setProperty('--c', line.color);
    one.onclick = () => delay(i);
    return one;
  }));
  return true;
}

function delay(i) {
  late[i] = late[i] >= 30 ? 0 : late[i] + 10;
  dart.delay(i, late[i]);
  const one = $('lines').children[i];
  one.classList.toggle('late', late[i] > 0);
  one.lastChild.textContent = net.lines[i].name + (late[i] ? ` ${late[i]} 分遅れ` : '');
  $('news').textContent = late[i] ? `${net.lines[i].name}は、${WHY[Math.floor(Math.random() * WHY.length)]}、${late[i]} 分遅れています。` : `${net.lines[i].name}は、何ごともなかったように動いています。`;
  search();
}

// 1 つめを押すと出発、2 つめで到着。そのあとは、また 1 つめから
let second = false;
function press(id) {
  if (second && id !== from) { to = id; second = false; $('news').textContent = ''; } else { from = id; second = true; $('news').textContent = `${net.stations[id].name}から、どこへ？`; }
  search();
}

const time = () => { const [h, m] = ($('time').value || '12:00').split(':').map(Number); return h * 60 + m + (h < 4 ? 1440 : 0); };

function search() {
  riding = null; $('me').style.display = 'none';
  $('from').value = from; $('to').value = to;
  found = from === to || second ? [] : JSON.parse(mode === '出発' ? dart.plan(from, to, time()) : dart.arriving(from, to, mode === '到着' ? time() : 1800));
  // はじめは、いちばん早いものを開いておく
  open = 0;
  show();
}

function card(one, i) {
  const bar = make('span', { className: 'bar' });
  let at = one.leave;
  for (const ride of one.rides) {
    const piece = make('i'); piece.style.cssText = `margin-left:${(ride.leave - at) / one.minutes * 100}%;width:${(ride.arrive - ride.leave) / one.minutes * 100}%;background:${net.lines[ride.line].color}`;
    bar.append(piece); at = ride.arrive;
  }
  const pick = make('button', { type: 'button', className: 'pick' }, make('b', { textContent: `${tell(one.leave)} → ${tell(one.arrive)}` }), bar, make('span', { textContent: `${one.minutes} 分、${one.rides.length > 1 ? `乗りかえ ${one.rides.length - 1} 回` : '乗りかえなし'}、${one.fare} 円` }));
  pick.setAttribute('aria-expanded', String(i === open));
  pick.onclick = () => { open = open === i ? -1 : i; riding = null; $('me').style.display = 'none'; show(); $('found').children[i]?.firstChild.focus(); };
  const box = make('li', {}, pick);
  if (i !== open) return box;
  const rows = one.rides.flatMap((ride, k) => {
    const by = make('li', { className: 'by', textContent: `${net.lines[ride.line].name}、${ride.stops.length - 1} 駅${ride.late ? `（${ride.late} 分遅れ）` : ''}` });
    by.style.setProperty('--c', net.lines[ride.line].color);
    const wait = one.rides[k + 1] ? one.rides[k + 1].leave - ride.arrive : 0;
    return [
      make('li', {}, make('time', { textContent: tell(ride.leave) }), net.stations[ride.stops[0]].name), by,
      ...(wait ? [make('li', {}, make('time', { textContent: tell(ride.arrive) }), net.stations[ride.stops.at(-1)].name, make('span', { className: 'wait', textContent: `　${wait} 分待つ` }))] : [make('li', {}, make('time', { textContent: tell(ride.arrive) }), net.stations[ride.stops.at(-1)].name)]),
    ];
  });
  const go = make('button', { type: 'button', className: 'main', textContent: riding === one ? '降りる' : '乗ってみる' });
  go.onclick = () => {
    if (riding) { riding = null; $('me').style.display = 'none'; } else {
      riding = one; now = one.leave - 1;
      if (!speed) $('speeds').children[1].click();
      $('map').scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    }
    show();
  };
  box.append(make('div', { className: 'trip' }, make('ul', {}, ...rows), go));
  return box;
}

function show() {
  const one = found[open];
  [...$('stops').children].forEach((stop, id) => stop.classList.toggle('end', id === from || (!second && id === to)));
  $('map').classList.toggle('dim', Boolean(one));
  $('route').replaceChildren(...(one?.rides.map((ride) => svg('polyline', { class: 'way', stroke: net.lines[ride.line].color, points: along(ride.stops, shift[ride.line]) })) ?? []));
  if (second) return $('found').replaceChildren();
  if (found.length) return $('found').replaceChildren(...found.map(card));
  const none = make('li', { className: 'none', textContent: from === to ? 'もう着いています。' : mode === '到着' ? 'どの電車でも、間に合いません。' : 'もう電車がありません。' });
  if (from !== to && mode === '出発') {
    const first = make('button', { type: 'button', textContent: '始発まで寝る' });
    first.onclick = () => { $('time').value = '05:00'; now = 299; search(); };
    none.append(make('div', { className: 'row' }, first));
  }
  $('found').replaceChildren(none);
}

function where(one) {
  for (const ride of one.rides) {
    if (now <= ride.leave) return [xy(ride.stops[0]), 0];
    for (let i = 0; i + 1 < ride.times.length; i++) {
      if (now > ride.times[i + 1]) continue;
      const part = Math.min(1, Math.max(0, (now - ride.times[i]) / (ride.times[i + 1] - ride.times[i]) * 1.25 - 0.125));
      const a = xy(ride.stops[i]); const b = xy(ride.stops[i + 1]);
      return [[a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part], shift[ride.line]];
    }
  }
  return [xy(one.rides.at(-1).stops.at(-1)), 0];
}

let before = performance.now(); let drawn = -1;
function tick(at) {
  const step = Math.min(100, at - before) / 1000; before = at;
  now += step * speed;
  if (now >= 1680) now -= 1440;
  if (now !== drawn) { drawn = now; draw(); }
  requestAnimationFrame(tick);
}
function draw() {
  $('clock').textContent = pad(now);
  const list = dart.running(now); const box = $('trains');
  while (box.children.length < list.length / 4) box.append(svg('rect', { class: 'train', x: -16, y: -10, width: 32, height: 20, rx: 6 }));
  while (box.children.length > list.length / 4) box.lastChild.remove();
  for (let i = 0; i < list.length; i += 4) {
    const a = xy(list[i + 1]); const b = xy(list[i + 2]); const part = list[i + 3]; const one = box.children[i / 4];
    one.setAttribute('transform', `translate(${a[0] + (b[0] - a[0]) * part} ${a[1] + (b[1] - a[1]) * part + shift[list[i]]}) rotate(${Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI})`);
    one.setAttribute('fill', net.lines[list[i]].color);
  }
  if (!riding) return;
  const [[x, y], move] = where(riding);
  $('me').style.display = ''; $('me').setAttribute('transform', `translate(${x} ${y + move - 6})`);
  if (now > riding.arrive + 0.5) { $('news').textContent = `${net.stations[to].name}に着きました。用事は、ありません。`; riding = null; show(); }
}

$('from').onchange = () => { from = +$('from').value; second = false; search(); };
$('to').onchange = () => { to = +$('to').value; second = false; search(); };
$('swap').onclick = () => { [from, to] = [to, from]; second = false; search(); };
$('time').onchange = search;
group($('modes'), ['出発', '到着', '終電'], mode, (name) => { mode = name; $('time').disabled = name === '終電'; second = false; search(); });
const SPEEDS = { 止める: 0, '1 秒で 1 分': 1, '4 分': 4 };
group($('speeds'), Object.keys(SPEEDS), speed ? '1 秒で 1 分' : '止める', (name) => { speed = SPEEDS[name]; });

const source = $('text').textContent.trim();
$('source').value = source;
const begin = () => { const pick = (name, or) => Math.max(0, net.stations.findIndex((one) => one.name === name)) || or; from = pick('手元', 0); to = pick('いかがでしたか', net.stations.length - 1); second = false; search(); };
$('source').oninput = () => { if (load($('source').value)) { begin(); draw(); } };
$('time').value = pad(now);
load(source); begin();
requestAnimationFrame(tick);
