import './style.css';
import { cpuDish, gpuDish, type Dish } from './dish.ts';
import { plant, RECIPES, seed, type Recipe, type Touch } from './recipe.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let canvas = $<HTMLCanvasElement>('dish');
let dish: Dish;
let recipe: Recipe & { name: string; file: string } = RECIPES[0];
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

$<HTMLFormElement>('letters').onsubmit = (event) => {
  event.preventDefault();
  let [行き先, 手, 高, 束, 筆]: [number, number, number, any, any] = [1, 0, 0, [...$<HTMLInputElement>('word').value.trim()], null];
  while (行き先) switch (行き先) {
    case 1: 行き先 = 束.length ? 2 : 0; break;
    case 2: 筆 = Object.assign(document.createElement('canvas'), { width: dish.size, height: dish.size }).getContext('2d')!; 行き先 = 束.length > 4 ? 3 : 4; break;
    // 皿は丸いので、4 字を超えたら 2 行にする
    case 3: 手 = Math.ceil(束.length / 2); 束 = [束.slice(0, 手).join(''), 束.slice(手).join('')]; 高 = 手; 行き先 = 5; break;
    case 4: 高 = 束.length; 束 = [束.join('')]; 行き先 = 5; break;
    case 5: 高 = Math.min((dish.size * 0.84) / 高, dish.size * 0.5); 筆.font = `900 ${高}px "BIZ UDPGothic", "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif`; 筆.textAlign = 'center'; 筆.textBaseline = 'middle'; 手 = 束.length; 行き先 = 6; break;
    case 6: if (手--) 筆.fillText(束[手], dish.size / 2, dish.size / 2 + (手 - (束.length - 1) / 2) * 高 * 1.1, dish.size * 0.88); else 行き先 = 7; break;
    case 7: 束 = 筆.getImageData(0, 0, dish.size, dish.size).data; dish.fill(plant(Array.from({ length: dish.size ** 2 }, (_, i) => Number(束[i * 4 + 3] > 127)), dish.size)); pending.length = 0; 行き先 = 8; break;
    // すぐに育てると、読む前に広がる
    case 8: running = false; label(); $('told').textContent = '植えました。「育てる」を押すと、字のまわりに、輪が広がります。'; 行き先 = 0; break;
  }
};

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
const knobs = ['speed', 'bands', 'sway'] as const;
const knob = (name: (typeof knobs)[number]) => $<HTMLInputElement>(`mix-${name}`);
/** 0 はつまみから皿へ、1 は皿からつまみへ。どちらも、最後は同じところを通る */
function 混ぜる(行き先: number, item?: typeof recipe): void {
  for (;;) switch (行き先) {
    case 0: recipe = { name: '自分の', file: 'mine', speed: Number(knob('speed').value), bands: Number(knob('bands').value), sway: Number(knob('sway').value) }; 行き先 = 3; break;
    case 1: recipe = item!; 行き先 = 2; break;
    case 2: for (const 名 of knobs) knob(名).value = `${recipe[名]}`; 行き先 = 4; break;
    case 3: for (const 一 of $('recipes').children) 一.setAttribute('aria-pressed', 'false'); 行き先 = 4; break;
    case 4: for (const 名 of knobs) $(`${名}-out`).textContent = recipe[名].toFixed(2); return;
  }
}
group('recipes', RECIPES, ({ name }) => name, (item) => 混ぜる(1, item));
混ぜる(1, RECIPES[0]);
for (const name of knobs) knob(name).oninput = () => 混ぜる(0);
group('tools', [1, 2] as const, (kind) => kind === 1 ? '植える' : 'ふき取る', (kind) => { tool = kind; });
const label = () => { $('run').textContent = running ? '止める' : '育てる'; };
$('run').onclick = () => { running = !running; $('told').textContent = ''; label(); };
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
