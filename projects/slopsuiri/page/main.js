// 推理の画面。事件を作るのも、考えるのも、Prolog（を動かす CoffeeScript）がする
const $ = (id) => document.getElementById(id);
const KINDS = { who: ['田中', '佐藤', '鈴木', '犬'], where: ['台所', '会議室', '屋上', '倉庫'], what: ['スプーン', 'ノート', '傘', '名刺'], when: ['1 時', '2 時', '3 時', '4 時'] };
const PAIRS = [['who', 'where'], ['who', 'what'], ['who', 'when'], ['where', 'what'], ['where', 'when'], ['what', 'when']];
const make = (tag, set = {}, ...kids) => { const one = Object.assign(document.createElement(tag), set); one.append(...kids); return one; };
const worker = new Worker(URL.createObjectURL(new Blob([$('worker').textContent], { type: 'text/javascript' })));
worker.postMessage({ rules: $('rules').textContent });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let now; let next; let waiting = false; let cells; let auto = 0;
const key = (left, right) => `${left.kind}-${left.name} ${right.kind}-${right.name}`;
const pickSeed = () => 1 + Math.floor(Math.random() * 999999);
const say = (text, mood = '') => { $('said').textContent = text; $('said').className = mood; };

function start(made) {
  now = made; cells = new Map(); stop();
  $('number').textContent = `事件 ${made.seed}`;
  $('clues').replaceChildren(...made.clues.map((text) => { const one = make('li', { textContent: text, tabIndex: 0 }); one.onclick = () => one.classList.toggle('used'); one.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); one.click(); } }; return one; }));
  $('tables').replaceChildren(...PAIRS.map(([a, b]) => make('table', {},
    make('thead', {}, make('tr', {}, make('th'), ...KINDS[b].map((name) => make('th', { scope: 'col', ariaLabel: name }, make('span', { textContent: name.replace(' ', '').replace('ー', '｜') }))))),
    make('tbody', {}, ...KINDS[a].map((left) => make('tr', {}, make('th', { scope: 'row', textContent: left }), ...KINDS[b].map((right) => {
      const one = make('button', { type: 'button' }); const id = `${a}-${left} ${b}-${right}`;
      cells.set(id, { one, mark: '', a, b, left, right }); one.onclick = () => { stop(); turn(id); };
      paint(cells.get(id));
      return make('td', {}, one);
    })))))));
  for (const one of $('suspects').children) one.disabled = false;
  say('マスを押すと、×、○ と変わります。○ を付けると、同じ列の残りは × になります。');
  worker.postMessage({ make: next = pickSeed() });
}

function paint(cell) {
  cell.one.textContent = { yes: '○', no: '×', '': '' }[cell.mark]; cell.one.className = cell.mark;
  cell.one.setAttribute('aria-label', `${cell.left}と${cell.right}: ${{ yes: '○', no: '×', '': 'まだ' }[cell.mark]}`);
}
function put(id, mark) {
  const cell = cells.get(id); cell.mark = mark; paint(cell);
  if (mark === 'yes') for (const other of cells.values()) if (other !== cell && other.a === cell.a && other.b === cell.b && (other.left === cell.left || other.right === cell.right) && other.mark !== 'no') { other.mark = 'no'; paint(other); }
}
function turn(id) { clear(); put(id, { '': 'no', no: 'yes', yes: '' }[cells.get(id).mark]); }
function clear() { for (const { one } of cells.values()) one.classList.remove('now', 'wrong'); for (const one of $('clues').children) one.classList.remove('now'); }

// 表にまだないことを、考えた順に 1 つ教える。まちがいがあれば、先にそれを言う
function hint() {
  clear();
  const wrong = now.steps.filter((step) => { const { mark } = cells.get(key(step.left, step.right)); return mark && (mark === 'yes') !== step.yes; });
  if (wrong.length) { for (const step of wrong) cells.get(key(step.left, step.right)).one.classList.add('wrong'); say(`${wrong.length} か所、つじつまが合いません。`, 'bad'); return false; }
  const step = now.steps.find((one) => !cells.get(key(one.left, one.right)).mark);
  if (!step) { say('表は、全部うまりました。'); return false; }
  const id = key(step.left, step.right);
  put(id, step.yes ? 'yes' : 'no'); cells.get(id).one.classList.add('now');
  if (step.clue >= 0) $('clues').children[step.clue].classList.add('now');
  say(step.text);
  return true;
}
function stop() { clearInterval(auto); auto = 0; $('auto').textContent = '機械に考えさせる'; }
$('hint').onclick = () => { stop(); hint(); };
$('auto').onclick = () => {
  if (auto) { stop(); return; }
  $('auto').textContent = '止める';
  auto = setInterval(() => { if (!hint()) { stop(); if (!$('said').className) say(`表が全部うまりました。台所にいたのは、${now.culprit}です。`, 'good'); } }, calm ? 1500 : 500);
};
$('clean').onclick = () => { stop(); for (const cell of cells.values()) { cell.mark = ''; paint(cell); } say(''); };
$('new').onclick = () => { stop(); if (next?.clues) { const made = next; start(made); } else { waiting = true; $('new').disabled = true; say('事件を探しています。'); } };
for (const name of KINDS.who) {
  const one = make('button', { type: 'button', textContent: name });
  one.onclick = () => {
    stop();
    if (name !== now.culprit) { say(`${name}ではありません。証拠が、合いません。`, 'bad'); one.disabled = true; return; }
    const [, , what, when] = now.rows.slice(KINDS.who.indexOf(name) * 4);
    say(`当たりです。${name}は、${when}に台所に来て、${what}で、プリンを食べました。${name === '犬' ? '反省はしていません。' : name === '佐藤' ? '「念のため」と話しています。' : '名前は書いてあったそうです。'}`, 'good');
  };
  $('suspects').append(one);
}
$('ask').onsubmit = (event) => { event.preventDefault(); $('answers').textContent = '……'; worker.postMessage({ seed: now.seed, ask: $('query').value }); };
worker.onmessage = ({ data }) => {
  if (data.said) { $('answers').textContent = data.said.join('\n'); return; }
  next = data;
  if (waiting) { waiting = false; $('new').disabled = false; start(data); }
};
worker.onerror = (event) => { say(`機械が止まりました: ${event.message}`, 'bad'); };
start(JSON.parse($('first').textContent));
