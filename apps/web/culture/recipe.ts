// Gray-Scott 反応拡散。2 つの液が混ざって、片方がもう片方を食べて増えると、模様ができる。
// 同じ計算を、WebGPU と、WebGPU のないブラウザーのための CPU の両方で書いてある。
export const RECIPES = [
  { name: '水玉', file: 'dots', feed: 0.0367, kill: 0.0649 },
  { name: '迷路', file: 'maze', feed: 0.029, kill: 0.057 },
  { name: '分裂', file: 'split', feed: 0.0235, kill: 0.0605 },
  { name: 'さんご', file: 'coral', feed: 0.0545, kill: 0.062 },
  { name: 'うごめく', file: 'writhe', feed: 0.018, kill: 0.051 },
] as const;
export interface Recipe { feed: number; kill: number }
export interface Touch { x: number; y: number; radius: number; kind: 0 | 1 | 2 } // 0 なし、1 植える、2 ふき取る

const SPREAD = { a: 1.0, b: 0.5 };

/** 初めの皿。まん中と、決まった数か所に種をまく */
export function seed(width: number, height: number, random: () => number, spots = 14): Float32Array<ArrayBuffer> {
  const cells = new Float32Array(width * height * 2);
  for (let i = 0; i < width * height; i++) cells[i * 2] = 1;
  for (let n = 0; n < spots; n++) {
    const [cx, cy] = n === 0 ? [width / 2, height / 2] : [random() * width, random() * height];
    dab(cells, width, height, { x: cx, y: cy, radius: 4 + random() * 4, kind: 1 });
  }
  return cells;
}

/** 形のとおりに種をまく。mask は 1 マスに 1 つで、0 でなければ植える */
export function plant(mask: ArrayLike<number>, size: number, cells = new Float32Array(size * size * 2)): Float32Array<ArrayBuffer> {
  // size は、ここから下では残りの数
  for (size = cells.length; size--; ) cells[size] = size & 1 ? (mask[size >> 1] ? 0.25 : 0) : mask[size >> 1] ? 0.5 : 1;
  return cells;
}

export function dab(cells: Float32Array, width: number, height: number, { x, y, radius, kind }: Touch) {
  if (!kind) return;
  for (let py = Math.max(0, Math.floor(y - radius)); py <= Math.min(height - 1, Math.ceil(y + radius)); py++) {
    for (let px = Math.max(0, Math.floor(x - radius)); px <= Math.min(width - 1, Math.ceil(x + radius)); px++) {
      if ((px - x) ** 2 + (py - y) ** 2 > radius ** 2) continue;
      const i = (py * width + px) * 2;
      cells[i] = kind === 1 ? 0.5 : 1;
      cells[i + 1] = kind === 1 ? 0.25 : 0;
    }
  }
}

/** 1 回分。端は反対側とつながっている */
export function step(from: Float32Array, to: Float32Array, width: number, height: number, { feed, kill }: Recipe) {
  for (let y = 0; y < height; y++) {
    const up = ((y + height - 1) % height) * width;
    const mid = y * width;
    const down = ((y + 1) % height) * width;
    for (let x = 0; x < width; x++) {
      const left = (x + width - 1) % width;
      const right = (x + 1) % width;
      const i = (mid + x) * 2;
      const a = from[i]!;
      const b = from[i + 1]!;
      const around = (c: number) => 0.2 * (from[(up + x) * 2 + c]! + from[(down + x) * 2 + c]! + from[(mid + left) * 2 + c]! + from[(mid + right) * 2 + c]!)
        + 0.05 * (from[(up + left) * 2 + c]! + from[(up + right) * 2 + c]! + from[(down + left) * 2 + c]! + from[(down + right) * 2 + c]!);
      const react = a * b * b;
      to[i] = Math.min(1, Math.max(0, a + SPREAD.a * (around(0) - a) - react + feed * (1 - a)));
      to[i + 1] = Math.min(1, Math.max(0, b + SPREAD.b * (around(1) - b) + react - (kill + feed) * b));
    }
  }
}

/** 広がり具合（0 から 1）。模様のあるマスの割合 */
export function grown(cells: Float32Array): number {
  let count = 0;
  for (let i = 1; i < cells.length; i += 2) if (cells[i]! > 0.12) count++;
  return count / (cells.length / 2);
}

export const SHADER = /* wgsl */ `
struct Dish { size: vec2u, feed: f32, kill: f32, touch_at: vec2f, touch_radius: f32, touch_kind: f32 }
@group(0) @binding(0) var<uniform> dish: Dish;
@group(0) @binding(1) var<storage, read> cells: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> next: array<vec2f>;

fn cell(x: u32, y: u32) -> vec2f { return cells[(y % dish.size.y) * dish.size.x + x % dish.size.x]; }

@compute @workgroup_size(8, 8)
fn grow(@builtin(global_invocation_id) id: vec3u) {
  let w = dish.size.x; let h = dish.size.y;
  if (id.x >= w || id.y >= h) { return; }
  let x = id.x; let y = id.y; let l = x + w - 1u; let r = x + 1u; let u = y + h - 1u; let d = y + 1u;
  let now = cell(x, y);
  let p = vec2f(f32(x), f32(y));
  if (dish.touch_kind > 0.5 && distance(p, dish.touch_at) <= dish.touch_radius) {
    // 触ったマスは、隣からにじませない
    next[y * w + x] = select(vec2f(1.0, 0.0), vec2f(0.5, 0.25), dish.touch_kind < 1.5);
    return;
  }
  let around = 0.2 * (cell(x, u) + cell(x, d) + cell(l, y) + cell(r, y)) + 0.05 * (cell(l, u) + cell(r, u) + cell(l, d) + cell(r, d));
  let react = now.x * now.y * now.y;
  let grown = vec2f(
    now.x + ${SPREAD.a.toFixed(1)} * (around.x - now.x) - react + dish.feed * (1.0 - now.x),
    now.y + ${SPREAD.b.toFixed(1)} * (around.y - now.y) + react - (dish.kill + dish.feed) * now.y);
  next[y * w + x] = clamp(grown, vec2f(0.0), vec2f(1.0));
}
`;

export const PAINT = /* wgsl */ `
struct Dish { size: vec2u, feed: f32, kill: f32, touch_at: vec2f, touch_radius: f32, touch_kind: f32 }
@group(0) @binding(0) var<uniform> dish: Dish;
@group(0) @binding(1) var<storage, read> cells: array<vec2f>;
struct Out { @builtin(position) at: vec4f, @location(0) uv: vec2f }

@vertex fn cover(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Out(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
fn amount(p: vec2i) -> f32 {
  let s = vec2i(dish.size);
  let q = clamp(p, vec2i(0), s - 1);
  return cells[u32(q.y * s.x + q.x)].y;
}
@fragment fn paint(in: Out) -> @location(0) vec4f {
  let p = in.uv * vec2f(dish.size) - 0.5;
  let i = vec2i(floor(p)); let f = fract(p);
  let b = mix(mix(amount(i), amount(i + vec2i(1, 0)), f.x), mix(amount(i + vec2i(0, 1)), amount(i + vec2i(1, 1)), f.x), f.y);
  let t = smoothstep(0.06, 0.34, b);
  let agar = vec3f(0.98, 0.90, 0.64); let rim = vec3f(0.90, 0.42, 0.20); let core = vec3f(0.36, 0.05, 0.22);
  return vec4f(mix(mix(agar, rim, smoothstep(0.0, 0.45, t)), core, smoothstep(0.45, 1.0, t)), 1.0);
}
`;
/** CPU で描くときの色。シェーダーと同じ */
export function color(b: number): [number, number, number] {
  const smooth = (from: number, to: number, x: number) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
  const t = smooth(0.06, 0.34, b);
  const [one, two] = [smooth(0, 0.45, t), smooth(0.45, 1, t)];
  return [[0.98, 0.9, 0.36], [0.9, 0.42, 0.05], [0.64, 0.2, 0.22]].map(([agar, rim, core]) => Math.round(255 * ((agar! + (rim! - agar!) * one) * (1 - two) + core! * two))) as [number, number, number];
}
