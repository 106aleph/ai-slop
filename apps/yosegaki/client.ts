import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { addNote, clamp, COLORS, Kind, MAX, notesOf, pack, retype, undoer, type Note } from './room.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const card = $('card');
const state = $('state');
const nameField = $<HTMLInputElement>('name');
const doc = new Y.Doc();
const notes = notesOf(doc);
const presence = new Awareness(doc);

let color = 0;
try { nameField.value = localStorage.getItem('yosegaki-name') ?? ''; color = Number(localStorage.getItem('yosegaki-color') ?? 0) % COLORS.length || 0; } catch { /* 覚えられなくても書ける */ }
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 同上 */ } };

const undo = undoer(doc);
/** 1 なら戻す、2 ならやり直す。キーから来たときは、どちらなのかを先に決める */
const back = (手: number | KeyboardEvent): void => {
  for (;;) {
    if (手 === 1 || 手 === 2) { if (!undo[(['undo', 'redo'] as const)[手 - 1]!]()) state.textContent = `${['戻す', 'やり直す'][手 - 1]}ものがありません。`; return; }
    if (typeof 手 === 'number') return;
    if (!(手.ctrlKey || 手.metaKey) || 手.target === nameField || !/^[zy]$/i.test(手.key)) { 手 = 0; continue; }
    手.preventDefault();
    手 = /y/i.test(手.key) || 手.shiftKey ? 2 : 1;
  }
};

// 通信。切れても書き続けられて、つながったら混ざる
let socket: WebSocket | null = null;
let wait = 500;
const send = (kind: number, body: Uint8Array) => { if (socket?.readyState === WebSocket.OPEN) socket.send(pack(kind, body)); };
function connect() {
  const one = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/room`);
  one.binaryType = 'arraybuffer';
  socket = one;
  one.onopen = () => { wait = 500; send(Kind.Vector, Y.encodeStateVector(doc)); announce(); tell(); };
  one.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
    const message = new Uint8Array(data);
    const body = message.subarray(1);
    if (message[0] === Kind.Vector) send(Kind.Update, Y.encodeStateAsUpdate(doc, body));
    else if (message[0] === Kind.Update) Y.applyUpdate(doc, body, 'server');
    else if (message[0] === Kind.Presence) applyAwarenessUpdate(presence, body, 'server');
  };
  one.onclose = ({ code }) => {
    removeAwarenessStates(presence, [...presence.getStates().keys()].filter((id) => id !== doc.clientID), 'server');
    if (code === 1008) { state.textContent = '書ける量を超えたので、切られました。開き直してください。'; return; }
    tell();
    setTimeout(connect, wait);
    wait = Math.min(10_000, wait * 2);
  };
}
doc.on('update', (update: Uint8Array, origin: unknown) => { if (origin !== 'server') send(Kind.Update, update); });
presence.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>, origin: unknown) => {
  if (origin !== 'server') send(Kind.Presence, encodeAwarenessUpdate(presence, [...added, ...updated, ...removed]));
});
addEventListener('pagehide', () => removeAwarenessStates(presence, [doc.clientID], 'left'));

const myName = () => nameField.value.trim() || '名無し';
function announce(at: { x: number; y: number } | null = null) { presence.setLocalState({ name: myName(), color, at }); }
function tell() {
  const people = presence.getStates().size;
  state.textContent = socket?.readyState !== WebSocket.OPEN ? '切れています。書いたものは、つながったら届きます。'
    : notes.size >= MAX.notes ? '色紙がいっぱいです。'
    : people > 1 ? `今、${people} 人で書いています。` : '今は、あなただけです。';
}

// 色紙
const shown = new Map<string, { box: HTMLElement; area: HTMLTextAreaElement; by: HTMLElement }>();
const spot = (event: { clientX: number; clientY: number }) => {
  const { left, top, width, height } = card.getBoundingClientRect();
  return { x: clamp(((event.clientX - left) * 100) / width), y: clamp(((event.clientY - top) * 100) / height) };
};

function fit(area: HTMLTextAreaElement) { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; }

function make(id: string) {
  const box = document.createElement('div');
  box.className = 'note';
  const area = document.createElement('textarea');
  Object.assign(area, { rows: 1, maxLength: MAX.text, placeholder: 'ここに書く' });
  area.addEventListener('input', () => { const text = notes.get(id)?.get('text') as Y.Text | undefined; if (text) retype(text, area.value.slice(0, MAX.text)); fit(area); });
  const foot = document.createElement('div');
  foot.className = 'by';
  const by = document.createElement('span');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '消す';
  remove.onclick = () => notes.delete(id);
  foot.append(by, remove);
  box.append(area, foot);
  by.addEventListener('pointerdown', (event) => { event.preventDefault(); by.setPointerCapture(event.pointerId); });
  by.addEventListener('pointermove', (event) => {
    if (!by.hasPointerCapture(event.pointerId)) return;
    const { x, y } = spot(event);
    const note = notes.get(id);
    if (note) doc.transact(() => { note.set('x', Math.min(88, Math.max(12, x))); note.set('y', Math.min(95, Math.max(5, y))); });
  });
  card.append(box);
  const made = { box, area, by };
  shown.set(id, made);
  return made;
}

function draw() {
  for (const [id, { box }] of shown) if (!notes.has(id)) { box.remove(); shown.delete(id); }
  notes.forEach((note: Note, id: string) => {
    const { box, area, by } = shown.get(id) ?? make(id);
    box.style.left = `${Number(note.get('x'))}%`;
    box.style.top = `${Number(note.get('y'))}%`;
    box.style.setProperty('--ink', COLORS[Number(note.get('color'))] ?? COLORS[0]);
    const name = String(note.get('name'));
    by.textContent = name;
    area.setAttribute('aria-label', `${name}さんの言葉`);
    const text = String(note.get('text'));
    if (area.value !== text) {
      // ほかの人が前のほうを書き換えても、自分のカーソルは同じ文字の横に残す
      const old = area.value;
      const shift = (at: number) => { let same = 0; while (same < at && old[same] === text[same]) same++; return same === at ? at : Math.max(0, at + text.length - old.length); };
      const [start, end] = [shift(area.selectionStart), shift(area.selectionEnd)];
      area.value = text;
      if (document.activeElement === area) area.setSelectionRange(start, end);
    }
    fit(area);
  });
  tell();
}
notes.observeDeep(draw);
addEventListener('resize', draw);

function write(at: { x: number; y: number }) {
  const id = addNote(doc, { name: myName(), color, x: Math.min(86, Math.max(14, at.x)), y: Math.min(93, Math.max(6, at.y)) });
  if (id) shown.get(id)?.area.focus();
}
card.addEventListener('click', (event) => { if (event.target === card) write(spot(event)); });
for (const 手 of [1, 2]) $(['undo', 'redo'][手 - 1]!).onclick = () => back(手);
// 欄が自分で戻すと、ほかの人の文字まで消えることがあるので、こちらで引き受ける
window.addEventListener('keydown', back);
$('write').onclick = () => write({ x: 20 + Math.random() * 60, y: 12 + Math.random() * 76 });

// 色紙を 1 枚の絵にする。画面の大きさには関係なく、同じ絵になる
$('photo').onclick = () => {
  const side = 1600;
  const paper = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const pen = paper.getContext('2d')!;
  const face = '"Klee One", "Hiragino Maru Gothic ProN", "BIZ UDPGothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
  pen.fillStyle = '#fffdf6';
  pen.fillRect(0, 0, side, side);
  pen.strokeStyle = '#c9a227';
  pen.lineWidth = 16;
  pen.strokeRect(8, 8, side - 16, side - 16);
  pen.textBaseline = 'middle';
  pen.textAlign = 'center';
  pen.globalAlpha = 0.22;
  pen.fillStyle = '#c0392b';
  pen.font = `700 176px "BIZ UDPMincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", serif`;
  pen.fillText('寄せ書き', side / 2, side / 2);
  pen.globalAlpha = 1;
  const [size, wide] = [46, side * 0.25];
  notes.forEach((note: Note) => {
    pen.fillStyle = COLORS[Number(note.get('color'))] ?? COLORS[0];
    pen.font = `700 ${size}px ${face}`;
    const lines = String(note.get('text')).split('\n').flatMap((line) => {
      const rows = [''];
      for (const letter of line) { if (pen.measureText(rows.at(-1)! + letter).width > wide) rows.push(''); rows[rows.length - 1] += letter; }
      return rows;
    });
    const [x, y] = [(Number(note.get('x')) / 100) * side - wide / 2, (Number(note.get('y')) / 100) * side];
    const top = y - (lines.length * size * 1.4 + 30) / 2 + size * 0.7;
    pen.textAlign = 'left';
    lines.forEach((line, i) => pen.fillText(line, x, top + i * size * 1.4));
    pen.font = `400 28px ${face}`;
    pen.fillText(String(note.get('name')), x, top + lines.length * size * 1.4 - 8);
  });
  paper.toBlob((blob) => {
    if (!blob) { state.textContent = '絵にできませんでした。'; return; }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'yosegaki.png' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    state.textContent = '保存しました。渡す人に、渡してください。';
  });
};

// ほかの人の手
const hands = new Map<number, HTMLElement>();
let moved = 0;
card.addEventListener('pointermove', (event) => { if (event.timeStamp - moved > 50) { moved = event.timeStamp; announce(spot(event)); } });
card.addEventListener('pointerleave', () => announce());
presence.on('change', () => {
  const states = presence.getStates() as Map<number, { name?: unknown; color?: unknown; at?: { x: unknown; y: unknown } | null }>;
  for (const [id, hand] of hands) if (!states.get(id)?.at) { hand.remove(); hands.delete(id); }
  for (const [id, { name, color: ink, at }] of states) {
    if (id === doc.clientID || !at) continue;
    let hand = hands.get(id);
    if (!hand) { hand = Object.assign(document.createElement('div'), { className: 'hand' }); hand.setAttribute('aria-hidden', 'true'); card.append(hand); hands.set(id, hand); }
    hand.textContent = String(name).slice(0, MAX.name);
    hand.style.left = `${clamp(Number(at.x) || 0)}%`;
    hand.style.top = `${clamp(Number(at.y) || 0)}%`;
    hand.style.setProperty('--ink', COLORS[Number(ink)] ?? COLORS[0]);
  }
  tell();
});

const NAMES = ['紺', '赤', '緑', '紫', '茶'];
COLORS.forEach((ink, i) => {
  const label = document.createElement('label');
  label.style.setProperty('--ink', ink);
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'ink', checked: i === color });
  input.setAttribute('aria-label', NAMES[i]!);
  input.onchange = () => { color = i; keep('yosegaki-color', String(i)); announce(); };
  label.append(input);
  $('colors').append(label);
});
nameField.oninput = () => { keep('yosegaki-name', nameField.value); announce(); };

draw();
connect();
