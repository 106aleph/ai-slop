// 石取りの画面。機械の手は、証明つきの Agda が決める
import { answer, total } from '../ishi.js';

const $ = (id) => document.getElementById(id);
const SHAPES = { '3・5・7': () => [3, 5, 7], '1・3・5・7': () => [1, 3, 5, 7], 気まぐれ: () => Array.from({ length: 3 + Math.floor(Math.random() * 3) }, () => 1 + Math.floor(Math.random() * 7)) };
const WAIT = matchMedia('(prefers-reduced-motion: reduce)').matches ? 300 : 800;
let shape = '3・5・7'; let rival = '機械が後'; let start; let piles; let turn; let picked; let busy = false; let round = 0;

function group(box, list, now, tap) {
  box.replaceChildren(...list.map((name) => {
    const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    one.setAttribute('aria-pressed', String(name === now));
    one.onclick = () => { for (const other of box.children) other.setAttribute('aria-pressed', String(other === one)); tap(name); };
    return one;
  }));
}
const say = (text, mood = '') => { $('said').textContent = text; $('machine').setAttribute('class', mood); };
const alone = () => rival !== '友だち'; const who = () => (alone() ? ['あなた', '機械'][turn] : ['先の人', '後の人'][turn]);

function mark() {
  document.querySelectorAll('.stones button').forEach((stone) => { const on = picked && Number(stone.dataset.pile) === picked[0] && Number(stone.dataset.at) >= picked[1]; stone.classList.toggle('on', Boolean(on)); stone.setAttribute('aria-pressed', String(Boolean(on))); });
  $('take').disabled = !picked || busy; $('take').textContent = picked ? `${piles[picked[0]] - picked[1]} 個取る` : '取る';
}
function draw() {
  const sum = total(piles);
  $('table').replaceChildren(...piles.map((count, pile) => {
    const row = document.createElement('div'); row.className = 'pile'; const stones = document.createElement('div'); stones.className = 'stones';
    for (let at = 0; at < count; at++) {
      const stone = document.createElement('button'); stone.type = 'button'; Object.assign(stone.dataset, { pile, at }); stone.append(document.createElement('i')); stone.setAttribute('aria-label', `${pile + 1} 番めの山から ${count - at} 個`);
      stone.onclick = () => { if (busy) return; if (picked && picked[0] === pile && picked[1] === at) { take(); return; } picked = [pile, at]; mark(); };
      stones.append(stone);
    }
    const bits = document.createElement('div'); bits.className = 'bits'; bits.setAttribute('aria-hidden', 'true');
    for (const k of [4, 2, 1]) { const cell = document.createElement('span'); if (count & k) for (let n = 0; n < k; n++) cell.append(document.createElement('b')); bits.append(cell); }
    row.append(stones, bits); return row;
  }));
  const row = document.createElement('div'); row.className = 'pile sum'; const bits = document.createElement('div'); bits.className = 'bits'; bits.setAttribute('role', 'img'); bits.setAttribute('aria-label', sum ? 'つりあっていない' : 'つりあっている');
  for (const k of [4, 2, 1]) { const cell = document.createElement('span'); cell.className = sum & k ? 'odd' : 'even'; cell.textContent = sum & k ? '余' : '組'; bits.append(cell); }
  row.append(bits); $('table').append(row); mark();
}

const left = () => piles.reduce((a, b) => a + b, 0);
function finish() {
  // 取れなくなった人が負け
  if (alone()) { if (turn === 1) say('取る石がありません。あなたの勝ちです。', 'sad'); else say('取る石がありませんね。証明のとおりです。', 'glad'); } else say(`${who()}は、もう取れません。${turn ? '先' : '後'}の人の勝ちです。`);
  $('take').disabled = true;
}
// 取った石を、上に消してから、形を変える
function change(next, then) {
  busy = true; const mine = round; const pile = piles.findIndex((n, k) => n !== next[k]);
  picked = [pile, next[pile]]; mark();
  setTimeout(() => {
    if (mine !== round) return;
    document.querySelectorAll('.stones .on').forEach((stone) => stone.classList.add('gone'));
    setTimeout(() => { if (mine !== round) return; piles = next; picked = undefined; turn = 1 - turn; busy = false; draw(); then(); }, WAIT * 0.6);
  }, turn === 1 && alone() ? WAIT : 0);
}
function take() { if (!picked || busy) return; const next = [...piles]; next[picked[0]] = picked[1]; change(next, go); }
function go() {
  if (!left()) { finish(); return; }
  if (!alone()) { say(`${who()}の番です。`); return; }
  if (turn === 0) return;
  let next = answer(piles);
  if (next) say(left() === next.reduce((a, b) => a + b, 0) + 1 ? '1 個だけ、もらいます。' : `${left() - next.reduce((a, b) => a + b, 0)} 個、もらいます。`, 'busy');
  else {
    // 負けの形。1 個だけ取って、まちがえてくれるのを待つ
    say('負けが証明されました。1 個だけ取って、ねばります。', 'sad'); next = [...piles]; next[next.indexOf(Math.max(...next))]--;
  }
  const mood = $('machine').getAttribute('class');
  change(next, () => { if (!left()) finish(); else if (mood === 'busy') say('あなたの番です。どう取っても、私が勝ちます。', 'glad'); else say('あなたの番です。', 'sad'); });
}
function begin(fresh) {
  round++; busy = false; picked = undefined; if (fresh) start = SHAPES[shape](); piles = [...start]; turn = rival === '機械が先' ? 1 : 0; draw();
  if (!alone()) { go(); return; }
  if (turn) go(); else if (answer(piles)) say('石を 1 つの山から好きなだけどうぞ。最後の 1 個を取った人の勝ちです。'); else say('お先にどうぞ。この形は、先の人が負けると証明されています。', 'glad');
}

$('take').onclick = take; $('again').onclick = () => begin(true);
$('why').onclick = () => { const on = $('why').getAttribute('aria-pressed') !== 'true'; $('why').setAttribute('aria-pressed', String(on)); $('table').classList.toggle('shown', on); };
group($('shapes'), Object.keys(SHAPES), shape, (name) => { shape = name; begin(true); });
group($('rivals'), ['機械が後', '機械が先', '友だち'], rival, (name) => { rival = name; begin(false); });
begin(true);
