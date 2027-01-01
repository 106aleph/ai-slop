// 皿の上で、ひとかたまりずつ、ゆっくり広がる。育った順に色の帯が付いて、めのうの縞のような輪になる。
// 小さな粒や穴が集まる模様は、集合体恐怖症の人につらいので、どの育て方でも出ないようにしてある。
// 1 マスは [育ってからの時間, 育ち具合]。同じ計算を、WebGPU と、WebGPU のないブラウザーのための CPU の両方で書いてある。
export const RECIPES = [
  { name: 'めのう', file: 'agate', speed: 2.4, bands: 0.8, sway: 0.5 },
  { name: '水紋', file: 'ripple', speed: 3, bands: 0.9, sway: 0 },
  { name: '年輪', file: 'rings', speed: 1.5, bands: 0.7, sway: 0.35 },
  { name: '大理石', file: 'marble', speed: 4, bands: 0.9, sway: 0.7 },
] as const;
/** speed は広がる速さ、bands は帯の細かさ、sway は形のゆがみ */
export interface Recipe { speed: number; bands: number; sway: number }
export interface Touch { x: number; y: number; radius: number; kind: 0 | 1 | 2 } // 0 なし、1 植える、2 ふき取る

const SPREAD = 0.04; // 隣への広がりやすさ
const MELT = 0.012; // 帯どうしの、なじみやすさ

/** 初めの皿。離れた丸い種をいくつもまくと、目玉が並んだようになるので、1 本のゆるい曲線にまく */
export function seed(width: number, height: number, random: () => number): Float32Array<ArrayBuffer> {
  const cells = new Float32Array(width * height * 2);
  const [turn, bend, slide] = [random() * Math.PI * 2, 0.1 + random() * 0.08, (random() - 0.5) * 0.1];
  for (let n = 0; n <= 120; n++) {
    const along = n / 120 - 0.5;
    const [u, v] = [along * 0.62, Math.sin(along * Math.PI * 2) * bend + slide];
    dab(cells, width, height, { x: width * (0.5 + u * Math.cos(turn) - v * Math.sin(turn)), y: height * (0.5 + u * Math.sin(turn) + v * Math.cos(turn)), radius: width * 0.016, kind: 1 });
  }
  return cells;
}

/** 形のとおりに種をまく。mask は 1 マスに 1 つで、0 でなければ植える */
export function plant(mask: ArrayLike<number>, size: number, cells = new Float32Array(size * size * 2)): Float32Array<ArrayBuffer> {
  // size は、ここから下では残りの数
  for (size = cells.length; size--; ) cells[size] = size & 1 && mask[size >> 1] ? 1 : 0;
  return cells;
}

export function dab(cells: Float32Array, width: number, height: number, { x, y, radius, kind }: Touch) {
  if (!kind) return;
  for (let py = Math.max(0, Math.floor(y - radius)); py <= Math.min(height - 1, Math.ceil(y + radius)); py++) {
    for (let px = Math.max(0, Math.floor(x - radius)); px <= Math.min(width - 1, Math.ceil(x + radius)); px++) {
      if ((px - x) ** 2 + (py - y) ** 2 > radius ** 2) continue;
      const i = (py * width + px) * 2;
      cells[i] = 0;
      cells[i + 1] = kind === 1 ? 1 : 0;
    }
  }
}

/** 場所ごとの育ちやすさ（-1 から 1）。端どうしがつながる、大きなうねり */
function lay(px: number, py: number) {
  const [x, y] = [px * Math.PI * 2, py * Math.PI * 2];
  return Math.sin(x * 2 + 1.7 * Math.sin(y * 2 + 0.6)) * 0.6 + Math.sin(y * 3 + 1.4 * Math.sin(x * 2 + 2.1)) * 0.4;
}
const lands = new Map<number, Float32Array>();
function landOf(width: number, height: number): Float32Array {
  const key = width * 10_000 + height;
  let land = lands.get(key);
  if (!land) lands.set(key, land = Float32Array.from({ length: width * height }, (_, i) => lay((i % width) / width, Math.floor(i / width) / height)));
  return land;
}

/** 1 回分。端は反対側とつながっている */
export function step(from: Float32Array, to: Float32Array, width: number, height: number, { speed, sway }: Recipe) {
  const land = landOf(width, height);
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
      const sides = [(up + x) * 2, (down + x) * 2, (mid + left) * 2, (mid + right) * 2];
      let [spread, melt] = [0, 0];
      for (const n of sides) { spread += from[n + 1]! - b; melt += from[n + 1]! * (from[n]! - a); }
      const more = (speed / 1000) * (1 + sway * land[mid + x]!);
      to[i + 1] = Math.min(1, Math.max(0, b + SPREAD * spread + more * b * (1 - b)));
      to[i] = b > 0.02 ? a + MELT * melt + b / 1000 : 0;
    }
  }
}

/** 広がり具合（0 から 1）。育ったマスの割合 */
export function grown(cells: Float32Array): number {
  let count = 0;
  for (let i = 1; i < cells.length; i += 2) if (cells[i]! > 0.3) count++;
  return count / (cells.length / 2);
}

const DISH = 'struct Dish { size: vec2u, speed: f32, bands: f32, touch_at: vec2f, touch_radius: f32, touch_kind: f32, sway: f32 }';
export const SHADER = /* wgsl */ `
${DISH}
@group(0) @binding(0) var<uniform> dish: Dish;
@group(0) @binding(1) var<storage, read> cells: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> next: array<vec2f>;

fn cell(x: u32, y: u32) -> vec2f { return cells[(y % dish.size.y) * dish.size.x + x % dish.size.x]; }
fn lay(p: vec2f) -> f32 {
  let q = p * 6.2831853;
  return sin(q.x * 2.0 + 1.7 * sin(q.y * 2.0 + 0.6)) * 0.6 + sin(q.y * 3.0 + 1.4 * sin(q.x * 2.0 + 2.1)) * 0.4;
}

@compute @workgroup_size(8, 8)
fn grow(@builtin(global_invocation_id) id: vec3u) {
  let w = dish.size.x; let h = dish.size.y;
  if (id.x >= w || id.y >= h) { return; }
  let x = id.x; let y = id.y;
  let now = cell(x, y);
  let p = vec2f(f32(x), f32(y));
  if (dish.touch_kind > 0.5 && distance(p, dish.touch_at) <= dish.touch_radius) {
    // 触ったマスは、隣からにじませない
    next[y * w + x] = vec2f(0.0, select(0.0, 1.0, dish.touch_kind < 1.5));
    return;
  }
  let sides = array<vec2f, 4>(cell(x, y + h - 1u), cell(x, y + 1u), cell(x + w - 1u, y), cell(x + 1u, y));
  var spread = 0.0; var melt = 0.0;
  for (var i = 0u; i < 4u; i++) { spread += sides[i].y - now.y; melt += sides[i].y * (sides[i].x - now.x); }
  let more = dish.speed / 1000.0 * (1.0 + dish.sway * lay(p / vec2f(dish.size)));
  let b = clamp(now.y + ${SPREAD} * spread + more * now.y * (1.0 - now.y), 0.0, 1.0);
  next[y * w + x] = vec2f(select(0.0, now.x + ${MELT} * melt + now.y / 1000.0, now.y > 0.02), b);
}
`;

export const PAINT = /* wgsl */ `
${DISH}
@group(0) @binding(0) var<uniform> dish: Dish;
@group(0) @binding(1) var<storage, read> cells: array<vec2f>;
struct Out { @builtin(position) at: vec4f, @location(0) uv: vec2f }

@vertex fn cover(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Out(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
fn at(p: vec2i) -> vec2f {
  let s = vec2i(dish.size);
  let q = clamp(p, vec2i(0), s - 1);
  return cells[u32(q.y * s.x + q.x)];
}
@fragment fn paint(in: Out) -> @location(0) vec4f {
  let p = in.uv * vec2f(dish.size) - 0.5;
  let i = vec2i(floor(p)); let f = fract(p);
  let c = mix(mix(at(i), at(i + vec2i(1, 0)), f.x), mix(at(i + vec2i(0, 1)), at(i + vec2i(1, 1)), f.x), f.y);
  let turn = c.x * dish.bands * 6.2831853;
  let one = 0.5 - 0.5 * cos(turn); let two = 0.5 - 0.5 * cos(turn * 0.37 + 0.8);
  let agar = vec3f(0.98, 0.94, 0.80);
  let ink = mix(mix(vec3f(0.56, 0.80, 0.70), vec3f(0.20, 0.55, 0.52), one), mix(vec3f(0.97, 0.80, 0.58), vec3f(0.86, 0.50, 0.42), one), two);
  return vec4f(mix(agar, ink, smoothstep(0.12, 0.5, c.y)), 1.0);
}
`;
/** CPU で描くときの色。シェーダーと同じ */
export function color(age: number, b: number, bands: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, (b - 0.12) / 0.38));
  const show = t * t * (3 - 2 * t);
  const turn = age * bands * Math.PI * 2;
  const [one, two] = [0.5 - 0.5 * Math.cos(turn), 0.5 - 0.5 * Math.cos(turn * 0.37 + 0.8)];
  const mix = (from: number, to: number, part: number) => from + (to - from) * part;
  return [[0.98, 0.56, 0.2, 0.97, 0.86], [0.94, 0.8, 0.55, 0.8, 0.5], [0.8, 0.7, 0.52, 0.58, 0.42]]
    .map(([agar, leaf, deep, sand, clay]) => Math.round(255 * mix(agar!, mix(mix(leaf!, deep!, one), mix(sand!, clay!, one), two), show))) as [number, number, number];
}
