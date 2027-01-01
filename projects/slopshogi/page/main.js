const $ = (id) => document.getElementById(id);
const worker = new Worker(URL.createObjectURL(new Blob([$('worker').textContent], { type: 'text/javascript' })));
const waiting = new Map();
let last = 0;
worker.onmessage = ({ data: { id, answer } }) => { waiting.get(id)(answer); waiting.delete(id); };
const ask = (order, ...args) => new Promise((done) => { waiting.set(++last, done); worker.postMessage({ id: last, order, args }); });

const NAMES = ['', '歩', '香', '桂', '銀', '金', '角', '飛', '玉', 'と', '杏', '圭', '全', '', '馬', '龍'];
const LONG = ['', '歩', '香', '桂', '銀', '金', '角', '飛', '玉', 'と', '成香', '成桂', '成銀', '', '馬', '龍'];
const ROWS = '一二三四五六七八九', FILES = '９８７６５４３２１';
const LEVELS = [[200, 1, 500], [500, 4, 70], [900, 30, 0], [3500, 30, 0]];
const STARTS = ['lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -', 'lnsgkgsnl/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -', 'lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -', '2sgkgs2/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -', '4k4/9/9/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w -'];
const TALK = {
  good: ['たぶん、こちらがいいです。', '念のため、勝っています。', '想定の範囲内です。'],
  even: ['いい勝負だと思います。たぶん。', 'どちらとも言えます。', '状況を注視しています。'],
  bad: ['これは仕様です。', '手元では勝っていました。', '再現しない局面です。', '次のバージョンで直します。'],
};
const any = (list) => list[Math.floor(Math.random() * list.length)];
const to = (move) => move & 127, from = (move) => (move >> 7) & 127, up = (move) => move >> 14;
const spot = (sq) => `${FILES[sq % 9]}${ROWS[Math.floor(sq / 9)]}`;

let now, picked = null, told = null, mode = 'play', me = 0, left = 0, busy = false, turn = 0;
/** 指した手。前の盤も残しておく */
let past = [];

const spell = ({ move, board }) => `${spot(to(move))}${from(move) > 81 ? `${NAMES[from(move) - 81]}打` : `${LONG[Math.abs(board[from(move)])]}${up(move) ? '成' : ''}(${9 - from(move) % 9}${Math.floor(from(move) / 9) + 1})`}`;
const face = (piece, mine) => { const one = document.createElement('span'); const kind = Math.abs(piece); one.className = `piece${kind > 8 ? ' up' : ''}${mine ? '' : ' foe'}`; one.textContent = NAMES[kind]; return one; };

// マスは作り直さない。フォーカスが外れないように
const cells = Array.from({ length: 81 }, (_, place) => { const cell = document.createElement('button'); cell.type = 'button'; cell.addEventListener('click', () => touch(me ? 80 - place : place)); $('board').append(cell); return cell; });
function draw() {
  const moves = picked === null ? [] : now.moves.filter((move) => from(move) === picked);
  const goals = new Set(moves.map(to));
  const before = past.at(-1)?.move;
  for (const [place, cell] of cells.entries()) {
    const sq = me ? 80 - place : place, piece = now.board[sq];
    cell.replaceChildren(...piece ? [face(piece, piece > 0 === !me)] : []);
    cell.className = [before !== undefined && to(before) === sq && 'last', picked === sq && 'from', goals.has(sq) && 'to', told && (to(told) === sq || from(told) === sq) && 'told', now.checked && Math.abs(piece) === 8 && piece > 0 === !now.side && 'danger'].filter(Boolean).join(' ');
    cell.setAttribute('aria-label', `${spot(sq)}${piece ? ` ${piece > 0 === !me ? '自分' : '相手'}の${LONG[Math.abs(piece)]}` : ''}${goals.has(sq) ? ' ここへ行ける' : ''}`);
  }
  for (const [id, who] of [['theirs', me ^ 1], ['mine', me]]) {
    const focus = document.activeElement?.dataset?.kind;
    $(id).replaceChildren(...[7, 6, 5, 4, 3, 2, 1].filter((kind) => now.hands[who][kind]).map((kind) => {
      const one = document.createElement('button'), count = now.hands[who][kind];
      one.type = 'button'; one.dataset.kind = kind; one.disabled = who !== me;
      one.setAttribute('aria-label', `${id === 'mine' ? '自分' : '相手'}の持ち駒 ${NAMES[kind]} ${count} 枚`);
      one.append(face(kind, who === me));
      if (count > 1) { const badge = document.createElement('small'); badge.textContent = count; one.append(badge); }
      if (who === me && picked === 81 + kind || told && who === now.side && from(told) === 81 + kind) one.classList.add('from');
      one.addEventListener('click', () => { if (!mayMove()) return; picked = picked === 81 + kind ? null : 81 + kind; told = null; draw(); });
      return one;
    }));
    if (id === 'mine' && focus) $(id).querySelector(`[data-kind="${focus}"]`)?.focus();
  }
  $('record').replaceChildren(...past.map((one) => { const line = document.createElement('li'); line.textContent = spell(one); return line; }));
  $('record').scrollTop = $('record').scrollHeight;
  $('back').disabled = busy || mode === 'watch' || !past.length;
  $('hint').disabled = !mayMove();
  $('copy').disabled = !past.length;
}
const mayMove = () => !busy && mode !== 'watch' && now.side === me && now.state === 0 && !done;
const say = (text) => { $('said').textContent = text; };
/** 形勢の棒。黒が自分 */
const gauge = (score, side) => { const mine = side === me ? score : -score, part = 100 / (1 + Math.exp(-mine / 600)); $('gauge').firstElementChild.style.width = `${part}%`; $('gauge').setAttribute('aria-label', `形勢 ${Math.round(part)} 対 ${100 - Math.round(part)}`); };
let done = false;

async function touch(sq) {
  if (!mayMove()) return;
  const moves = picked === null ? [] : now.moves.filter((move) => from(move) === picked && to(move) === sq);
  if (!moves.length) { const piece = now.board[sq]; picked = piece && piece > 0 === !me && picked !== sq ? sq : null; told = null; draw(); return; }
  let move = moves[0];
  if (moves.length > 1) { const yes = await choose(Math.abs(now.board[picked])); if (yes === null) return; move = moves.find((one) => !!up(one) === yes); }
  await put(move);
}
function choose(kind) {
  const box = $('promote'), [yes, no] = box.querySelectorAll('button');
  yes.textContent = `成る（${LONG[kind + 8]}）`; no.textContent = `そのまま（${LONG[kind]}）`;
  box.showModal();
  return new Promise((answer) => { let choice = null; yes.onclick = () => { choice = true; box.close(); }; no.onclick = () => { choice = false; box.close(); }; box.onclose = () => answer(choice); });
}
async function put(move) {
  const board = now.board, mine = turn, next = await ask('play', move);
  if (mine !== turn || !next) return;
  past.push({ move, board }); now = next; picked = told = null;
  draw();
  if (mode === 'tsume') await defend(); else await follow();
}
/** 終わっていなければ、相手に番を渡す */
async function follow() {
  const mine = turn;
  if (now.state) { finish(); return; }
  if (mode !== 'watch' && now.side === me) { if (now.checked) say('王手です。'); return; }
  busy = true; draw();
  if (mode !== 'watch') say('考えています…');
  const [ms, depth, wobble] = mode === 'watch' ? [350, 30, past.length < 8 ? 60 : 0] : LEVELS[$('level').value];
  const began = performance.now();
  const { move, score, depth: deep, nodes } = await ask('think', ms, depth, wobble);
  // あっという間に指されると、どこが動いたか分からない
  await new Promise((go) => setTimeout(go, Math.max(0, 450 - (performance.now() - began))));
  if (mine !== turn) return;
  gauge(score, now.side);
  busy = false;
  const words = `${any(score > 250 ? TALK.good : score < -250 ? TALK.bad : TALK.even)}（${deep} 手先まで、${nodes.toLocaleString('ja-JP')} 局面）`;
  say(mode === 'watch' ? `${now.side ? '後手' : '先手'}: ${words}` : words);
  await put(move);
}
function finish() {
  done = true;
  const winner = now.state === 1 ? now.side ^ 1 : now.side;
  say(now.state === 2 ? '千日手です。同じ局面が 4 回出たので、なかったことになりました。' : now.state === 4 ? '長くなったので、ここまでにします。' : `${now.state === 3 ? '王手をかけ続けたので反則です。' : '詰みました。'}${mode === 'watch' ? `${winner ? '後手' : '先手'}の勝ちです。` : winner === me ? 'あなたの勝ちです。想定外でした。' : 'あなたの負けです。仕様です。'}`);
  draw();
}

// 詰将棋。攻めるほうが自分
async function defend() {
  const mine = turn;
  const wrong = (text) => { done = true; say(`${text}「待った」で戻れます。`); draw(); };
  if (!now.checked) { wrong('王手になっていません。'); return; }
  if (now.state === 1) { done = true; say('詰みました。正解です。'); draw(); return; }
  left -= 2;
  busy = true;
  const move = await ask('resist', left + 2);
  if (mine !== turn) return;
  const board = now.board, next = await ask('play', move);
  if (mine !== turn) return;
  busy = false; past.push({ move, board }); now = next;
  if (left < 1 || !await ask('mates', left)) { if (mine === turn) wrong('逃げられました。'); return; }
  say(`あと ${left} 手です。`);
  draw();
}

let start = '';
async function begin() {
  const mine = ++turn;
  picked = told = null; done = false; past = []; busy = true;
  gauge(0, 0);
  let next;
  if (mode === 'tsume') {
    me = 0; left = Number($('plies').value);
    say('問題を作っています…');
    next = await ask('invent', left);
    if (mine !== turn) return;
    say(next ? `${left} 手詰めです。王手だけで、詰ませてください。` : '思いつきませんでした。もう一度押してください。');
    next ||= await ask('setup', '4k4/9/4P4/9/9/9/9/9/9 b G2r2b3g4s4n4l17p');
  } else {
    me = mode === 'watch' ? 0 : Number($('seat').value);
    next = await ask('setup', STARTS[mode === 'watch' ? 0 : $('handicap').value]);
    say(mode === 'watch' ? '' : 'お願いします。');
  }
  if (mine !== turn) return;
  start = next.sfen; now = next; busy = false;
  draw();
  if (mode !== 'tsume') await follow();
}
$('new').addEventListener('click', begin);
for (const id of ['handicap', 'seat', 'plies']) $(id).addEventListener('change', begin);
for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => {
  mode = button.dataset.mode;
  for (const one of document.querySelectorAll('[data-mode]')) one.setAttribute('aria-pressed', String(one === button));
  $('play-tools').hidden = mode !== 'play'; $('tsume-tools').hidden = mode !== 'tsume'; $('gauge').hidden = mode === 'tsume';
  $('new').textContent = mode === 'tsume' ? '別の問題' : 'はじめから';
  void begin();
});
$('back').addEventListener('click', async () => {
  turn++;
  // 自分の番まで戻す
  let times = now.side === me ? 2 : 1;
  times = Math.min(times, past.length);
  now = await ask('undo', times);
  past.splice(past.length - times); picked = told = null; done = false;
  if (mode === 'tsume') left = Number($('plies').value) - past.length;
  say(mode === 'tsume' ? `あと ${left} 手です。` : '見なかったことにします。');
  draw();
  if (now.side !== me) await follow();
});
$('hint').addEventListener('click', async () => {
  const mine = turn;
  busy = true; draw();
  const move = mode === 'tsume' ? await ask('answer', left) : (await ask('think', 1200, 30, 0)).move;
  if (mine !== turn) return;
  busy = false; picked = null; told = move;
  say(`${spell({ move, board: now.board })} はどうでしょう。${mode === 'tsume' ? '' : '責任は取れません。'}`);
  draw();
});
$('copy').addEventListener('click', async () => {
  const text = `# slopshogi\n開始局面: ${start}\n手数----指手---------\n${past.map((one, i) => `${String(i + 1).padStart(4)} ${spell(one)}`).join('\n')}\n`;
  try { await navigator.clipboard.writeText(text); $('copy').textContent = 'コピーしました'; } catch { $('copy').textContent = 'コピーできません'; }
  setTimeout(() => { $('copy').textContent = '棋譜をコピー'; }, 1500);
});
await ask('load', Uint8Array.from(atob($('wasm').textContent), (one) => one.charCodeAt(0)));
await begin();
