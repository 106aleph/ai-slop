// README の看板を撮り直す。使い方: cd apps && npm run banner（Chrome だけあればよい。場所は CHROME で指定できる）
// 階は入口のページから、街は docs/city.html から取る。絵が変わるとファイル名も変わるので、古い絵が残って見えることはない。
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
// 1 度に見せる階の数と、1 枚を見せるコマの数（1 コマ 160 ミリ秒）
const ROWS = 5;
const HOLD = 13;
const SIZE = { width: 1040, height: 680 };

const floors = [...readFileSync(`${root}docs/index.html`, 'utf8').matchAll(/<b>(\d+F)<\/b><span>(.+?)<\/span>/g)].map(([, floor, name]) => ({ floor: floor!, name: name! }));
const pages = Math.ceil(floors.length / ROWS);
const FRAMES = pages * HOLD;
const tree = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 1e7 }).trim().split('\n')
  .map((path) => ({ path, type: 'blob', size: statSync(root + path, { throwIfNoEntry: false })?.size ?? 0 }));

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: SIZE, serviceWorkers: 'block' });
await context.route('https://api.github.com/**', (route) => route.fulfill({ json: { tree }, headers: { 'access-control-allow-origin': '*' } }));
await context.route('http://localhost/**', (route) => route.fulfill({ body: readFileSync(`${root}docs/city.html`), contentType: 'text/html; charset=utf-8' }));

const city = await context.newPage();
await city.goto('http://localhost/city.html');
await city.locator('canvas').waitFor();
await city.addStyleTag({ content: '.label,.home,aside{display:none!important} #app{display:grid!important;grid-template-columns:1fr!important} .view{height:100vh!important}' });
await city.waitForTimeout(1500);
await city.mouse.move(520, 340);
await city.mouse.wheel(0, -520);
await city.waitForTimeout(300);
await city.mouse.down();
await city.mouse.move(520, 322, { steps: 4 });
await city.mouse.up();

const sign = await context.newPage();
await sign.setViewportSize({ width: 1200, height: 680 });
await sign.setContent(readFileSync(new URL('sign.html', import.meta.url), 'utf8'));
// 最後の 1 枚が余白だらけにならないよう、下の 5 階をまとめて見せる
const turn = (page: number) => sign.evaluate(({ floors, all }) => {
  document.querySelector('ul')!.replaceChildren(...floors.map(({ floor, name }) => { const item = document.createElement('li'); item.append(Object.assign(document.createElement('b'), { textContent: floor }), name); return item; }));
  document.querySelector('.all')!.textContent = `全 ${all} 階`;
  for (const item of document.querySelectorAll('li')) if (item.scrollWidth > item.clientWidth) throw new Error(`看板に入りません: ${item.textContent}`);
}, { floors: floors.slice(Math.max(0, Math.min(page * ROWS, floors.length - ROWS))).slice(0, ROWS), all: floors.length });

const shots: Buffer[] = [];
for (let i = 0; i < FRAMES; i++) {
  if (i % HOLD === 0) await turn(i / HOLD);
  await city.waitForTimeout(140);
  const view = `data:image/png;base64,${(await city.screenshot()).toString('base64')}`;
  await sign.evaluate(async (view) => { const city = document.querySelector<HTMLImageElement>('#city')!; city.src = view; await city.decode(); }, view);
  shots.push(await sign.screenshot());
  // 画面の高さの分だけ横に引くと、ちょうど 1 周する
  await city.mouse.move(180, 600);
  await city.mouse.down();
  await city.mouse.move(180 + SIZE.height / FRAMES, 600, { steps: 2 });
  await city.mouse.up();
}
await browser.close();

const save = (kind: string, image: Buffer) => {
  const name = `${kind}-${createHash('sha256').update(image).digest('hex').slice(0, 10)}.webp`;
  for (const old of readdirSync(`${root}docs`).filter((file) => new RegExp(`^${kind}(-[0-9a-f]{10})?\\.webp$`).test(file))) rmSync(`${root}docs/${old}`);
  writeFileSync(`${root}docs/${name}`, image);
  return name;
};
const moving = save('banner', await sharp(shots, { join: { animated: true } }).webp({ quality: 70, effort: 6, loop: 0, delay: shots.map(() => 160) }).toBuffer());
const still = save('banner-still', await sharp(shots[0]!).webp({ quality: 82 }).toBuffer());

const readme = readFileSync(`${root}README.md`, 'utf8')
  .replace(/docs\/banner(-[0-9a-f]{10})?\.webp/, `docs/${moving}`).replace(/docs\/banner-still(-[0-9a-f]{10})?\.webp/, `docs/${still}`)
  .replace(/alt="館内案内[^"]*"/, `alt="館内案内。ここから入れます。${floors.map(({ floor, name }) => `${floor} ${name}`).join('、')}"`);
writeFileSync(`${root}README.md`, readme);
console.log(`docs/${moving}（${floors.length} 階、街は ${tree.length} 棟）`);
