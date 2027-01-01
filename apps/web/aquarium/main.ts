// eval を使わずに動かすための部品。CSP で eval を止めているので要る
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics, Rectangle, Sprite, type Texture } from 'pixi.js';
import { listCommits, REPO, type Commit } from '../shared/github.ts';
import { at, KINDS, knock, stock, swim, type Fish, type Food } from './school.ts';
import { 盛る, 鍋 } from '../shared/noodle.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (text: string) => { $('status').textContent = text; };
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLOOR = 54;

let only = -1;
for (const [kind, { name, word, color }] of KINDS.entries()) {
  const one = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => choose(only === kind ? -1 : kind);
  const dot = document.createElement('i');
  dot.style.background = `#${color.toString(16).padStart(6, '0')}`;
  button.append(dot, `${word} は ${name}`);
  one.append(button);
  $('kinds').append(one);
}

/** 右向きの魚。長さ 100 で描いて、縮めて使う */
function shape(kind: number): { body: Graphics; tail: Graphics } {
  const { color } = KINDS[kind]!;
  const body = new Graphics();
  const tail = new Graphics();
  const eye = (x: number, y: number, r: number) => body.circle(x, y, r).fill(0xffffff).circle(x + r * 0.25, y, r * 0.55).fill(0x06283a);
  if (kind === 0) {
    body.moveTo(46, 0).bezierCurveTo(30, -34, -22, -34, -38, 0).bezierCurveTo(-22, 34, 30, 34, 46, 0).fill(color).moveTo(14, -25).quadraticCurveTo(-8, -52, -28, -30).lineTo(-22, -18).fill(0xffa27f).ellipse(-2, 12, 12, 6).fill(0xffa27f);
    tail.moveTo(0, 0).bezierCurveTo(-20, -46, -50, -42, -56, -30).quadraticCurveTo(-34, 0, -56, 30).bezierCurveTo(-50, 42, -20, 46, 0, 0).fill({ color: 0xffa27f, alpha: 0.9 });
    eye(28, -6, 7);
  } else if (kind === 1) {
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; body.moveTo(Math.cos(a) * 30, Math.sin(a) * 28).lineTo(Math.cos(a) * 43, Math.sin(a) * 40).stroke({ width: 4, color: 0xe6a51c }); }
    body.ellipse(0, 0, 36, 32).fill(color).ellipse(4, 14, 26, 15).fill(0xfff4cf).ellipse(38, 4, 6, 8).fill(0xe6a51c);
    tail.poly([0, 0, -18, -13, -18, 13]).fill(0xe6a51c);
    eye(18, -10, 9);
  } else if (kind === 2) {
    body.moveTo(50, 0).quadraticCurveTo(14, -17, -42, -3).lineTo(-42, 3).quadraticCurveTo(14, 17, 50, 0).fill(color).moveTo(44, -3).quadraticCurveTo(10, -15, -42, -3).lineTo(-42, 0).quadraticCurveTo(10, -2, 44, -3).fill(0x3f7fa6);
    tail.poly([0, 0, -18, -15, -11, 0, -18, 15]).fill(0x3f7fa6);
    eye(36, -2, 4);
  } else if (kind === 3) {
    body.ellipse(2, 0, 42, 24).fill(color);
    for (const x of [18, -12]) body.rect(x - 5, -23 + Math.abs(x) * 0.1, 11, 46 - Math.abs(x) * 0.2).fill(0xffffff);
    body.ellipse(-4, -24, 20, 7).fill(0x06283a);
    tail.ellipse(-10, 0, 14, 13).fill(color).ellipse(-22, 0, 4, 11).fill(0x06283a);
    eye(32, -5, 5);
  } else if (kind === 4) {
    body.moveTo(48, 6).bezierCurveTo(44, -26, 4, -20, -46, -2).lineTo(-46, 6).quadraticCurveTo(10, 26, 48, 6).fill(color);
    for (const [y, x] of [[-14, 64], [10, 70], [22, 60]] as const) body.moveTo(44, 4).quadraticCurveTo(54, y, x, y).stroke({ width: 3, color });
    tail.moveTo(0, 0).quadraticCurveTo(-18, -18, -28, -10).quadraticCurveTo(-22, 4, -28, 14).quadraticCurveTo(-14, 14, 0, 0).fill(0x7562bd);
    eye(32, -7, 5);
  } else {
    body.ellipse(0, 0, 42, 20).fill(color);
    tail.poly([0, 0, -22, -16, -22, 16]).fill(0x4fa58d);
    body.moveTo(24, -8).lineTo(34, 2).moveTo(34, -8).lineTo(24, 2).stroke({ width: 4, color: 0x06283a });
  }
  return { body, tail };
}

const app = new Application();
await app.init({ resizeTo: $('tank'), background: 0x0b6c8c, antialias: true, resolution: Math.min(2, devicePixelRatio), autoDensity: true, preference: 'webgl' });
$('tank').append(app.canvas);
const back = new Graphics();
const rays = new Container();
const weeds = new Graphics();
const shoal = new Container();
const bits = new Graphics();
const murk = new Graphics();
app.stage.addChild(back, rays, weeds, shoal, bits, murk);

// 魚の絵は種類ごとに 1 枚だけ描いて、使い回す
const pictures = KINDS.map((_, kind) => {
  const { body, tail } = shape(kind);
  const take = (one: Graphics): { texture: Texture; x: number; y: number } => { const { x, y } = one.getLocalBounds(); return { texture: app.renderer.generateTexture({ target: one, resolution: 2, antialias: true }), x, y }; };
  return { body: take(body), tail: take(tail) };
});
const TAIL = [-34, -32, -40, -36, -42, -38];

let commits: Commit[] = [];
let fish: Fish[] = [];
let sprites: { all: Container; tail: Sprite }[] = [];
let food: (Food & { speed: number })[] = [];
const bubbles = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), r: 1.5 + Math.random() * 4 }));
let chosen = -1;
/** 見せたい魚。ほかは、うすくする */
let spotlight: ((i: number) => boolean) | null = null;
let ate = 0;
let dirty = 0;
let time = 0;

const tank = () => ({ width: app.screen.width, height: app.screen.height, floor: FLOOR });

function scenery() {
  const { width, height } = tank();
  back.clear();
  // 上は明るく、底は暗い
  for (let i = 0; i < 40; i++) { const t = i / 39; const mix = (a: number, b: number) => Math.round(a + (b - a) * t); back.rect(0, (height * i) / 40, width, height / 40 + 1).fill((mix(0x17, 0x05) << 16) | (mix(0x93, 0x35) << 8) | mix(0xb4, 0x52)); }
  back.moveTo(0, height - FLOOR * 0.7).bezierCurveTo(width * 0.3, height - FLOOR * 1.5, width * 0.6, height - FLOOR * 0.2, width, height - FLOOR).lineTo(width, height + 200).lineTo(0, height + 200).fill(0xc9a86a);
  for (let i = 0; i < 60; i++) back.ellipse(((i * 97.3) % 100) / 100 * width, height - 4 - ((i * 37.7) % 30), 3 + (i % 5), 2 + (i % 3)).fill(i % 3 ? 0xa98a52 : 0xe6cf9b);
  for (const old of rays.removeChildren()) old.destroy();
  for (let i = 0; i < 5; i++) { const ray = new Graphics().poly([-30, 0, 30, 0, 190, height * 0.95, 20, height * 0.95]).fill({ color: 0xffffff, alpha: 0.05 }); ray.x = width * (0.05 + i * 0.21); rays.addChild(ray); }
}
function raise() {
  for (const old of shoal.removeChildren()) old.destroy({ children: true });
  fish = stock(commits.map(({ title }) => title), tank());
  sprites = fish.map(({ kind, size }) => {
    const all = new Container();
    const { body, tail } = pictures[kind]!;
    const back = new Sprite(tail.texture);
    back.pivot.set(-tail.x, -tail.y);
    back.x = TAIL[kind]!;
    const front = new Sprite(body.texture);
    front.position.set(body.x, body.y);
    all.addChild(back, front);
    all.scale.set(size / 50);
    shoal.addChild(all);
    return { all, tail: back };
  });
}

function pick(i: number) {
  chosen = i;
  const commit = commits[i];
  $('card').hidden = !commit;
  if (!commit) return;
  const { name, word } = KINDS[fish[i]!.kind]!;
  $('who').textContent = `${name}（${word}）、${i + 1} 匹目`;
  $('title').textContent = commit.title;
  $<HTMLAnchorElement>('link').href = `${REPO}/commit/${commit.sha}`;
}
const tap = (x: number, y: number) => { const ran = knock(fish, x, y, Math.min(190, tank().width * 0.25)); status(ran ? `${ran} 匹が逃げました。` : '誰も気にしていません。'); };
app.canvas.addEventListener('pointerdown', ({ offsetX: x, offsetY: y }) => { const found = at(fish, x, y); pick(found); if (found < 0) tap(x, y); });
$('call').onclick = () => { if (fish.length) pick(Math.floor(Math.random() * fish.length)); };
$('knock').onclick = () => tap(tank().width / 2, tank().height / 2);
$('feed').onclick = () => {
  const { width } = tank();
  const middle = width * (0.2 + Math.random() * 0.6);
  for (let i = 0; i < 14; i++) food.push({ x: Math.min(width - 20, Math.max(20, middle + (Math.random() - 0.5) * Math.min(260, width * 0.6))), y: -Math.random() * 40, speed: 24 + Math.random() * 20 });
  food = food.slice(-120);
  status('エサをまきました。水が少し汚れます。');
};
$('photo').onclick = () => {
  // 画面の外にはみ出した魚で、写真が広がらないようにする
  const photo = app.renderer.extract.canvas({ target: app.stage, frame: new Rectangle(0, 0, app.screen.width, app.screen.height), resolution: 2 }) as HTMLCanvasElement;
  photo.toBlob((blob) => {
    if (!blob) { status('写真を撮れませんでした。'); return; }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'slop-aquarium.png' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    status('写真を撮りました。フラッシュは、たいていません。');
  });
};
/** その種類だけを、はっきり見せる */
function choose(kind: number) {
  let 手 = 0, 行き先 = 4;
  for (const 印 of $('kinds').getElementsByTagName('button')) 印.setAttribute('aria-pressed', `${手++ === kind}`);
  // ここから先は、手は匹数
  手 = 0;
  while (行き先--) {
    if (行き先 === 3) { only = kind; asked = ''; spotlight = kind < 0 ? null : (i) => fish[i]!.kind === kind; }
    else if (行き先 === 2) { if (spotlight && chosen >= 0 && !spotlight(chosen)) pick(-1); }
    else if (行き先 === 1) { if (手 < fish.length) { 鍋.手 = (手 ? 鍋.手 : 0) + Number(fish[手]!.kind === kind); 手++; 行き先 = 2; } else if (!手) 鍋.手 = 0; }
    else status(kind < 0 ? 'みんな見えるようにしました。' : `${KINDS[kind]!.name}は${鍋.手 ? ` ${鍋.手} 匹います` : '、いません'}。`);
  }
}
// 探すたびに、見つかった魚を順に呼ぶ
let asked = '';
$<HTMLFormElement>('search').onsubmit = (event) => {
  event.preventDefault();
  if (only >= 0) choose(-1);
  let [行き先, 手, 束] = [1, $<HTMLInputElement>('word').value.normalize('NFKC').trim().toLowerCase(), [] as number[]];
  while (行き先) switch (行き先) {
    case 1: 行き先 = 手 ? 2 : 5; break;
    case 2: commits.forEach(({ title, sha }, i) => { if (title.normalize('NFKC').toLowerCase().includes(手) || sha.startsWith(手)) 束.push(i); }); 行き先 = 束.length ? 3 : 5; break;
    // chosen は、前に呼んだ魚。言葉が同じなら、その次から
    case 3: 鍋.前 = (手 === asked && 束.find((i) => i > chosen)) || 束[0]; asked = 手; 行き先 = 4; break;
    case 4: 鍋.束 = new Set(束); spotlight = ((網: Set<number>) => (i: number) => 網.has(i))(鍋.束); pick(鍋.前); status(`「${手}」の魚が ${束.length} 匹います。${束[1] === undefined ? '' : 'もう一度押すと、次の魚へ移ります。'}`); 行き先 = 0; break;
    case 5: spotlight = null; asked = ''; pick(-1); status(手 ? `「${手}」の魚は、いません。` : 'みんな見えるようにしました。'); 行き先 = 0; break;
  }
};
$('clean').onclick = () => { status(dirty < 0.02 ? 'もともときれいでした。' : '水を替えました。'); dirty = 0; };

function draw(dt: number) {
  const { width, height } = tank();
  time += dt;
  weeds.clear();
  for (let i = 0; i < Math.max(5, width / 90); i++) {
    const x = ((i * 61.8) % 100) / 100 * width;
    const tall = 60 + ((i * 47) % 90) * (height / 850);
    weeds.moveTo(x, height - 20);
    for (let j = 1; j <= 6; j++) weeds.lineTo(x + Math.sin(time * 0.9 + i + j * 0.6) * j * 3.2, height - 20 - (tall * j) / 6);
    weeds.stroke({ width: 7 - (i % 3), color: i % 2 ? 0x1f8f5f : 0x2fae74, cap: 'round', join: 'round' });
  }
  for (const [i, ray] of rays.children.entries()) { ray.alpha = 0.55 + Math.sin(time * 0.4 + i * 1.7) * 0.45; ray.skew.x = Math.sin(time * 0.15 + i) * 0.08; }
  for (const [i, one] of fish.entries()) {
    const { all, tail } = sprites[i]!;
    const way = one.vx < 0 ? -1 : 1;
    // びっくりしたフグは、ふくらむ
    const puff = 1 + (one.kind === 1 ? one.scared * 0.9 : 0) + (i === chosen ? 0.6 : 0);
    const scale = (one.size / 50) * puff;
    all.alpha = !spotlight || spotlight(i) ? 1 : 0.16;
    all.position.set(one.x, one.y);
    // 向きは、少しずつ裏返る
    all.scale.x += (way * scale - all.scale.x) * Math.min(1, dt * 9);
    all.scale.y = scale;
    all.rotation = Math.max(-0.7, Math.min(0.7, Math.atan2(one.vy, Math.abs(one.vx)))) * way;
    tail.scale.x = 0.8 + Math.sin(time * (5 + Math.hypot(one.vx, one.vy) * 0.07) + one.turn) * 0.3;
  }
  bits.clear();
  for (const { x, y } of food) bits.circle(x, y, 3.5).fill(0x8a4b1f);
  for (const bubble of bubbles) { bubble.y -= dt * 0.06 * (1 + bubble.r / 4); if (bubble.y < 0) { bubble.y = 1; bubble.x = Math.random(); } bits.circle(bubble.x * width + Math.sin(time * 2 + bubble.r * 9) * 4, bubble.y * height, bubble.r).stroke({ width: 1.2, color: 0xffffff, alpha: 0.6 }); }
  if (chosen >= 0) { const one = fish[chosen]!; bits.circle(one.x, one.y, one.size * 1.35).stroke({ width: 3, color: 0xffffff }); }
  murk.clear().rect(0, 0, width, height).fill({ color: 0x4e6b1e, alpha: dirty });
}
let noticed = 0;
function turn(seconds: number) {
  // 絵を描くのが遅い機械でも、魚は同じ速さで泳ぐ。裏に回っていた間の分は、進めない
  const total = Math.min(1, seconds);
  for (let left = total; left > 0; left -= 0.05) step(Math.min(0.05, left));
  draw(total);
}
function step(dt: number) {
  const { height } = tank();
  for (const one of food) one.y += one.speed * dt;
  const before = food.length;
  food = food.filter(({ y }) => y < height - 18);
  dirty = Math.min(0.5, dirty + (before - food.length) * 0.02 + dt * 0.0006);
  const now = swim(fish, food, tank(), dt);
  ate += now;
  if (now && performance.now() - noticed > 400) { noticed = performance.now(); status(`エサを ${ate} 粒食べました。`); }
}

async function load() {
  try { commits = await listCommits(5); } catch (error) {
    status(error instanceof Error && /[ぁ-ん]/.test(error.message) ? error.message : '魚を運べませんでした。つながっているか確かめて、開き直してください。');
    return;
  }
  raise();
  status(`${fish.length} 匹います。${commits.length >= 500 ? '入りきらない分は、海にいます。' : ''}`);
}
scenery();
let wide = app.screen.width;
// 窓の大きさが同じでも、文字が折り返すと水槽の高さが変わる
new ResizeObserver(() => app.resize()).observe($('tank'));
app.renderer.on('resize', () => { scenery(); if (Math.abs(app.screen.width - wide) > 120) { wide = app.screen.width; pick(-1); raise(); } });
draw(0);
await load();
// 動きを減らす設定なら、ゆっくり泳ぐ
app.ticker.add(({ elapsedMS }) => turn((elapsedMS / 1000) * (CALM ? 0.25 : 1)));
