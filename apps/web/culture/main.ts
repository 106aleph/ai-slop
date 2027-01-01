import './style.css';
import { cpuDish, gpuDish, type Dish } from './dish.ts';
import { RECIPES, seed, type Touch } from './recipe.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let canvas = $<HTMLCanvasElement>('dish');
let dish: Dish;
let recipe: { name: string; file: string; feed: number; kill: number } = RECIPES[0];
let tool: 1 | 2 = 1;
let running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let touch: Touch = { x: 0, y: 0, radius: 0, kind: 0 };
const pending: Touch[] = [];

const point = (event: PointerEvent): Touch => {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  return { x: ((event.clientX - left) / width) * dish.size, y: ((event.clientY - top) / height) * dish.size, radius: dish.size * (tool === 1 ? 0.012 : 0.05), kind: tool };
};
function listen() {
  canvas.onpointerdown = (event) => { canvas.setPointerCapture(event.pointerId); touch = point(event); pending.push(touch); };
  canvas.onpointermove = (event) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    const to = point(event);
    // 速く動かしても、線が途切れないようにする
    const parts = Math.min(24, Math.ceil(Math.hypot(to.x - touch.x, to.y - touch.y) / to.radius));
    for (let i = 1; i <= parts; i++) pending.push({ ...to, x: touch.x + ((to.x - touch.x) * i) / parts, y: touch.y + ((to.y - touch.y) * i) / parts });
    touch = to;
  };
}

/** GPU の描き先にした canvas は、ほかの描き方に変えられないので、新しいものに替える */
function renew() { const fresh = canvas.cloneNode() as HTMLCanvasElement; canvas.replaceWith(fresh); canvas = fresh; }
async function prepare(allowGpu = true) {
  let made = allowGpu ? await gpuDish(canvas, 512, () => { renew(); void prepare(false); }) : null;
  if (!made) { if (allowGpu) renew(); made = cpuDish(canvas, 200); }
  dish = made;
  $('by').textContent = made.name === 'WebGPU' ? 'GPU で、26 万マスを育てています。' : 'このブラウザーでは WebGPU を使えないので、CPU で 4 万マスを育てています。';
  listen();
  fresh();
}
function fresh() { dish.fill(seed(dish.size, dish.size, Math.random)); pending.length = 0; }

const NOTHING: Touch = { x: 0, y: 0, radius: 0, kind: 0 };
let busy = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const speed = Number($<HTMLInputElement>('speed').value);
  const steps = running ? (dish.name === 'WebGPU' ? speed * 2 : speed) : 0;
  const marks = pending.splice(0, 24);
  if (marks.length === 0) dish.frame(steps, recipe, NOTHING);
  else marks.forEach((mark, i) => dish.frame(i === marks.length - 1 ? steps : 0, recipe, mark));
  if (now - busy > 1000) { busy = now; void dish.measure().then((part) => { $('grown').textContent = `${(part * 100).toFixed(1)}%`; }); }
}

const group = <T>(id: string, items: readonly T[], name: (item: T) => string, pick: (item: T) => void) => {
  const buttons = items.map((item, i) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name(item) });
    button.setAttribute('aria-pressed', String(i === 0));
    button.onclick = () => { buttons.forEach((one) => one.setAttribute('aria-pressed', String(one === button))); pick(item); };
    return button;
  });
  $(id).append(...buttons);
};
const [feed, kill] = [$<HTMLInputElement>('feed'), $<HTMLInputElement>('kill')];
const mixed = () => { $('feed-out').textContent = recipe.feed.toFixed(4); $('kill-out').textContent = recipe.kill.toFixed(4); };
const choose = (item: typeof recipe) => { recipe = item; feed.value = String(item.feed); kill.value = String(item.kill); mixed(); };
group('recipes', RECIPES, ({ name }) => name, choose);
choose(RECIPES[0]);
feed.oninput = kill.oninput = () => {
  recipe = { name: '自分の', file: 'mine', feed: Number(feed.value), kill: Number(kill.value) };
  for (const one of $('recipes').children) one.setAttribute('aria-pressed', 'false');
  mixed();
};
group('tools', [1, 2] as const, (kind) => kind === 1 ? '植える' : 'ふき取る', (kind) => { tool = kind; });
const label = () => { $('run').textContent = running ? '止める' : '育てる'; };
$('run').onclick = () => { running = !running; label(); };
$('fresh').onclick = fresh;
$('wipe').onclick = () => pending.push({ x: dish.size / 2, y: dish.size / 2, radius: dish.size, kind: 2 });
$('photo').onclick = () => {
  // 描いた直後でないと、GPU の絵は消えている
  dish.frame(0, recipe, NOTHING);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `slop-${recipe.file}.png` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  });
};
label();
await prepare();
requestAnimationFrame(frame);
