import './style.css';
import { dark } from '../shared/rooms.ts';
import { DOORS, type Door } from './doors.ts';
import { framed, LIVE, make, type Leave } from './live.ts';
import { story } from './story.ts';

const records = Object.fromEntries(Object.entries(import.meta.glob<string>('./live/records/*.txt', { query: '?raw', import: 'default', eager: true })).map(([path, text]) => [path.replace(/.*\/|\.txt$/g, ''), text]));
const doors = document.getElementById('doors')!;
const room = document.getElementById('room')!;
let leave: Leave = () => {};

const tint = (one: HTMLElement, { wall }: Door) => { one.style.setProperty('--wall', wall); one.style.setProperty('--on', dark(wall) ? '#fffdf6' : '#1b2230'); };
for (const door of DOORS) {
  const link = make('a', { href: `#${door.name}` });
  link.innerHTML = `<svg viewBox="0 0 100 96" aria-hidden="true">${door.art}</svg>`;
  link.append(make('b', { textContent: door.title }), make('small', { textContent: door.about }));
  if (door.live) link.append(make('i', { textContent: 'ここで動く' }));
  tint(link, door);
  doors.append(link);
}

/** 打ったところと、出てきたところを、見分けられるように */
function terminal(text: string) {
  const pre = make('pre', { className: 'terminal', tabIndex: 0 });
  for (const line of text.trimEnd().split('\n')) pre.append(make('span', { className: /^\$ /.test(line) ? 'typed' : /^# /.test(line) ? 'note' : '', textContent: `${line}\n` }));
  return pre;
}

async function enter(moved: boolean) {
  leave();
  leave = () => {};
  const door = DOORS.find(({ name }) => `#${name}` === location.hash);
  for (const link of doors.querySelectorAll('a')) { if (link.hash === location.hash) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current'); }
  room.hidden = !door;
  room.replaceChildren();
  document.title = door ? `${door.title} | 別館` : '別館';
  if (!door) return;
  tint(room, door);
  const command = `curl -L https://github.com/106aleph/ai-slop/archive/main.tar.gz | tar xz --strip=2 ai-slop-main/projects/${door.name}`;
  const copy = make('button', { type: 'button', textContent: 'コピー' });
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(command); copy.textContent = 'コピーしました'; } catch { getSelection()?.selectAllChildren(code); copy.textContent = '選びました'; } });
  const code = make('code', { textContent: command });
  const inside = make('div', { className: 'inside' });
  const source = make('a', { href: `https://github.com/106aleph/ai-slop/tree/main/projects/${door.name}`, textContent: '説明と中身' });
  room.append(
    make('header', {}, make('h2', { textContent: door.title }), make('p', { textContent: door.about }), make('p', { className: 'made' }, `${door.name}、${door.lang}`, source)),
    inside,
    make('div', { className: 'take' }, make('h3', { textContent: '持って帰る' }), make('div', {}, code, copy)),
  );
  if (moved) { room.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); room.focus({ preventScroll: true }); }
  const open = door.live && (LIVE[door.name] ?? framed(door.name, door.title));
  if (!open) { inside.append(story(door.name), make('details', {}, make('summary', { textContent: '本当に動かした記録' }), terminal(records[door.name]!))); return; }
  const here = location.hash;
  const done = await open(inside);
  // 用意しているあいだに、別の部屋へ移っていた
  if (location.hash === here && inside.isConnected) leave = done; else done();
}
addEventListener('hashchange', () => void enter(true));
void enter(Boolean(location.hash));
