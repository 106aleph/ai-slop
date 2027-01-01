// README の看板を撮り直す。使い方: cd apps && npm run banner（Chrome だけあればよい。場所は CHROME で指定できる）
// 本館の部屋は shared/rooms.ts、別館の部屋は projects/ から取る。絵が変わるとファイル名も変わるので、古い絵が残って見えることはない。
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { dark, picture, ROOMS } from '../shared/rooms.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const FRAMES = 52;
const annex = readdirSync(`${root}projects`, { withFileTypes: true }).filter((one) => one.isDirectory()).length;

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-sandbox'] });
const sign = await browser.newPage({ viewport: { width: 1200, height: 600 } });
await sign.setContent(readFileSync(new URL('sign.html', import.meta.url), 'utf8'));
await sign.evaluate(({ rooms, annex }) => {
  const list = document.querySelector('ul')!;
  list.style.setProperty('--rows', String(Math.ceil(rooms.length / 2)));
  // 上の階から、左、右、左、右と並べる
  for (const [i, { floor, name, wall, light, art }] of rooms.entries()) {
    const item = document.createElement('li');
    item.className = `${i % 2 ? 'right' : 'left'} off`;
    item.style.cssText = `--wall: ${wall}; grid-row: ${Math.floor(i / 2) + 1}; color: ${light ? '#fffdf6' : '#1b2230'}`;
    item.innerHTML = `<i>${floor}F</i><span>${name}</span>${art}`;
    list.append(item);
    // 絵が名前に重なるなら、絵のほうを小さくする
    const [text, picture] = [document.createRange(), item.querySelector('svg')!];
    text.selectNodeContents(item.querySelector('span')!);
    const room = item.getBoundingClientRect().right - text.getBoundingClientRect().right - 16;
    if (room < 150) picture.style.width = `${Math.max(0, room)}px`;
    if (room < 40) throw new Error(`看板に入りません: ${name}`);
  }
  // 入口は、いちばん下の段の、空いている側。空いていなければ、下に 1 段足す
  const door = document.createElement('li');
  door.className = 'right door';
  door.style.gridRow = String(Math.floor(rooms.length / 2) + 1);
  if (rooms.length % 2 === 0) { door.style.gridColumn = '1 / -1'; }
  door.innerHTML = '<span>入口</span>';
  list.append(door);
  document.querySelector('.annex small')!.textContent = `${annex} 室`;
  document.querySelector('.rooms')!.append(...Array.from({ length: annex }, (_, i) => { const one = document.createElement('s'); one.style.setProperty('--c', ['#f2b705', '#1f7fd1', '#e8643c', '#2d9d5f', '#7a4fc4', '#1aa7b8', '#ef7fb0'][i % 7]!); return one; }));
}, { rooms: ROOMS.map((room) => ({ ...room, light: dark(room.wall), art: picture(room) })), annex });

const shots: Buffer[] = [];
const rows = Math.ceil(ROOMS.length / 2);
for (let i = 0; i < FRAMES; i++) {
  await sign.evaluate(({ part, i, rows, rooms }) => {
    // 下から上へ行って、下へ戻る。階に着くたびに少し止まる
    const trip = (part < 0.5 ? part * 2 : 2 - part * 2) * (rows - 1);
    const at = Math.min(rows - 1, Math.floor(trip) + Math.min(1, Math.max(0, (trip % 1) * 2.4 - 0.9)));
    const row = rows - 1 - at;
    const items = [...document.querySelectorAll<HTMLElement>('li:not(.door)')];
    const first = items[0]!.parentElement!.getBoundingClientRect().top;
    const car = document.querySelector<HTMLElement>('#car')!;
    const top = (n: number) => items[Math.min(items.length - 1, n * 2)]!.getBoundingClientRect().top - first;
    const low = Math.floor(row);
    car.style.top = `${top(low) + (top(Math.min(rows - 1, low + 1)) - top(low)) * (row - low)}px`;
    const near = Math.round(row);
    const open = Math.abs(row - near) < 0.05;
    car.querySelector('b')!.textContent = `${rooms[Math.min(rooms.length - 1, near * 2)]}F`;
    for (const [n, item] of items.entries()) { const on = open && Math.floor(n / 2) === near; item.classList.toggle('on', on); item.classList.toggle('off', !on); }
    for (const [n, one] of [...document.querySelectorAll('.rooms s')].entries()) one.classList.toggle('lit', n === (i * 3) % 20);
  }, { part: i / FRAMES, i, rows, rooms: ROOMS.map(({ floor }) => floor) });
  shots.push(await sign.screenshot({ fullPage: true }));
}
await browser.close();

const save = (kind: string, image: Buffer) => {
  const name = `${kind}-${createHash('sha256').update(image).digest('hex').slice(0, 10)}.webp`;
  for (const old of readdirSync(`${root}docs`).filter((file) => new RegExp(`^${kind}(-[0-9a-f]{10})?\\.webp$`).test(file))) rmSync(`${root}docs/${old}`);
  writeFileSync(`${root}docs/${name}`, image);
  return name;
};
const moving = save('banner', await sharp(shots, { join: { animated: true } }).webp({ quality: 78, effort: 6, loop: 0, delay: shots.map(() => 150) }).toBuffer());
const still = save('banner-still', await sharp(shots[0]!).webp({ quality: 82 }).toBuffer());

const readme = readFileSync(`${root}README.md`, 'utf8')
  .replace(/docs\/banner(-[0-9a-f]{10})?\.webp/, `docs/${moving}`).replace(/docs\/banner-still(-[0-9a-f]{10})?\.webp/, `docs/${still}`)
  .replace(/alt="館内案内[^"]*"/, `alt="館内案内。ここから入れます。${ROOMS.map(({ floor, name }) => `${floor}F ${name}`).join('、')}、別館 ${annex} 室"`);
writeFileSync(`${root}README.md`, readme);
console.log(`docs/${moving}（${ROOMS.length} 階、別館 ${annex} 室）`);
