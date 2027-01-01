import { stl } from '../src/stl.js';

const $ = (id) => document.getElementById(id);
const texts = JSON.parse($('texts').textContent);
const NAMES = { slop: 'スロップ', yunomi: '湯のみ', kabin: 'ねじれた花びん', haguruma: '歯車' };
const WORDS = [['球', '球 20'], ['箱', '箱 30 20 10'], ['円柱', '円柱 10 30'], ['円すい', '円すい 15 5 30'], ['輪', '輪 20 4'], ['足す', '|> 足す (球 10)'], ['引く', '|> 引く (球 10)'], ['重なり', '|> 重なり (球 20)'], ['とかす', '|> とかす 8 (球 10)'], ['動かす', '|> 動かす 10 0 0'], ['上へ', '|> 上へ 10'], ['回す', '|> 回す 0 90 0'], ['大きく', '|> 大きく 2'], ['ふくらます', '|> ふくらます 2'], ['くり抜く', '|> くり抜く 2'], ['ねじる', '|> ねじる 1'], ['並べる', '|> 並べる 4 12 0 0'], ['ぐるり', '|> ぐるり 6 30']];

// ---- 見せるところ ----
const canvas = $('view'), gl = canvas.getContext('webgl2', { antialias: true });
const VERTEX = `#version 300 es
in vec3 place, normal;
uniform mat3 turn; uniform vec3 middle; uniform float scale, zoom;
out vec3 where_, normal_; out float high;
void main() {
  vec3 p = turn * (place - middle) * scale;
  where_ = p; normal_ = turn * normal; high = place.z;
  gl_Position = vec4(p.x * zoom, p.z * zoom, (p.y * 0.25), 1.0 + p.y * 0.28);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 where_, normal_; in float high;
uniform float top, layer; uniform vec3 paint;
out vec4 color;
void main() {
  if (high > top) discard;
  vec3 flat_ = normalize(cross(dFdx(where_), dFdy(where_)));
  if (dot(flat_, vec3(0.0, -1.0, 0.0)) < 0.0) flat_ = -flat_;
  vec3 n = normalize(normal_);
  // 輪切りにしたとき、裏側が見えたら、中だと分かる色にする
  if (!gl_FrontFacing) { color = vec4(mix(paint * 0.45, vec3(0.85, 0.21, 0.24), 0.45) * (0.7 + 0.3 * dot(flat_, normalize(vec3(-0.4, -0.5, 0.8)))), 1.0); return; }
  // 角では、なめらかにしない
  if (dot(n, flat_) < 0.86) n = flat_;
  float key = max(0.0, dot(n, normalize(vec3(-0.55, -0.6, 0.75)))), side = max(0.0, dot(n, normalize(vec3(0.9, -0.3, 0.1))));
  float shine = pow(max(0.0, dot(reflect(vec3(0.0, 1.0, 0.0), n), normalize(vec3(-0.55, -0.6, 0.75)))), 30.0);
  vec3 seen = paint * (0.34 + 0.72 * key + 0.16 * side) + 0.16 * shine;
  if (layer > 0.0) seen *= 0.9 + 0.1 * smoothstep(0.0, 0.25, abs(fract(high / layer) - 0.5));
  color = vec4(seen, 1.0);
}`;
let program, spots, buffers, count = 0, shape = null;
let yaw = -1.9, pitch = 0.45, zoom = 1, touched = matchMedia('(prefers-reduced-motion: reduce)').matches, printing = 0, drawn = 0;
function wake() {
  program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const one = gl.createShader(kind); gl.shaderSource(one, source); gl.compileShader(one); gl.attachShader(program, one); }
  gl.linkProgram(program); gl.useProgram(program);
  spots = Object.fromEntries(['turn', 'middle', 'scale', 'zoom', 'top', 'layer', 'paint'].map((name) => [name, gl.getUniformLocation(program, name)]));
  buffers = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
  gl.enable(gl.DEPTH_TEST);
}
function put({ points, faces }) {
  const normals = new Float32Array(points.length);
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3], u = [0, 1, 2].map((k) => points[b + k] - points[a + k]), v = [0, 1, 2].map((k) => points[c + k] - points[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const at of [a, b, c]) for (let k = 0; k < 3; k++) normals[at + k] += n[k];
  }
  for (const [i, [name, data]] of [['place', points], ['normal', normals]].entries()) { const at = gl.getAttribLocation(program, name); gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[2]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
  count = faces.length;
}
function draw(now) {
  requestAnimationFrame(draw);
  const passed = Math.min(50, now - drawn || 0), side = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio));
  drawn = now;
  if (!touched) yaw += passed * 0.0005;
  if (canvas.width !== side) canvas.width = canvas.height = side;
  gl.viewport(0, 0, side, side); gl.clearColor(0.79, 0.875, 0.91, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (!shape || !count) return;
  const { low, high } = shape, [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), -Math.sin(pitch), Math.cos(pitch)];
  // 列ごとに並べる。たてに回してから、手前に倒す
  gl.uniformMatrix3fv(spots.turn, false, [cy, sy * cp, sy * -sp, -sy, cy * cp, cy * -sp, 0, sp, cp]);
  gl.uniform3f(spots.middle, ...[0, 1, 2].map((k) => (low[k] + high[k]) / 2));
  gl.uniform1f(spots.scale, 1.8 / Math.hypot(...[0, 1, 2].map((k) => high[k] - low[k]))); gl.uniform1f(spots.zoom, zoom);
  if (printing) { printing += passed / 5000; if (printing >= 2) { printing = 0; $('print').textContent = '印刷のまね'; $('said').textContent = ''; } }
  const part = printing ? printing - 1 : 1;
  gl.uniform1f(spots.top, low[2] + (high[2] - low[2]) * part + 1e-3); gl.uniform1f(spots.layer, printing ? (high[2] - low[2]) / 60 : 0);
  gl.uniform3f(spots.paint, 0.95, 0.6, 0.2);
  gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
}
const fingers = new Map();
canvas.addEventListener('pointerdown', (event) => { canvas.setPointerCapture(event.pointerId); fingers.set(event.pointerId, event); touched = true; });
canvas.addEventListener('pointermove', (event) => {
  const before = fingers.get(event.pointerId);
  if (!before) return;
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
  const old = fingers.size === 2 ? gap() : 0;
  fingers.set(event.pointerId, event);
  if (fingers.size === 2) closer(gap() / Math.max(1, old));
  else { yaw += (event.clientX - before.clientX) * 0.01; lean((event.clientY - before.clientY) * 0.01); }
});
for (const name of ['pointerup', 'pointercancel']) canvas.addEventListener(name, (event) => fingers.delete(event.pointerId));
const closer = (by) => { zoom = Math.max(0.5, Math.min(4, zoom * by)); }, lean = (by) => { pitch = Math.max(-1.5, Math.min(1.5, pitch + by)); };
canvas.addEventListener('keydown', (event) => { const way = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[event.key]; if (!way) return; event.preventDefault(); touched = true; yaw += way[0]; lean(way[1]); });
$('near').addEventListener('click', () => closer(1.25)); $('far').addEventListener('click', () => closer(0.8));
$('print').addEventListener('click', () => { printing = printing ? 0 : 1; $('print').textContent = printing ? 'やめる' : '印刷のまね'; });

// ---- 形を作るところ ----
const worker = new Worker(URL.createObjectURL(new Blob([$('worker').textContent], { type: 'text/javascript' })));
let asked = 0, timer = 0, busy = false, waiting = null;
const ask = (fine) => { const job = { id: asked, text: $('source').value, fine }; if (busy) waiting = job; else { busy = true; worker.postMessage(job); } };
const fix = (number, digits = 0) => number.toLocaleString('ja-JP', { maximumFractionDigits: digits });
worker.onmessage = ({ data }) => {
  busy = false;
  if (waiting) { const job = waiting; waiting = null; busy = true; worker.postMessage(job); }
  if (data.id !== asked) return;
  $('save').disabled = Boolean(data.why) || !data.faces.length;
  if (data.why) { $('said').textContent = `${data.line} 行目: ${data.why}`; return; }
  if (!data.faces.length) { $('said').textContent = '何も残りませんでした。'; $('size').textContent = ''; count = 0; return; }
  $('said').textContent = '';
  const low = [Infinity, Infinity, Infinity], high = low.map((one) => -one);
  for (let i = 0; i < data.points.length; i++) { low[i % 3] = Math.min(low[i % 3], data.points[i]); high[i % 3] = Math.max(high[i % 3], data.points[i]); }
  shape = { ...data, low, high };
  put(shape);
  const grams = data.volume / 1000 * 1.24;
  $('size').textContent = `${[0, 1, 2].map((k) => fix(high[k] - low[k])).join(' × ')} ミリ。中まで詰めて印刷すると ${fix(grams, 1)} グラム、${grams > 400 ? '終わるころには、飽きている' : `だいたい ${fix(Math.max(0.2, grams / 12), 1)} 時間`}`;
  if (data.fine < 90) ask(100);
};
const change = (wait = 250) => { clearTimeout(timer); timer = setTimeout(() => { asked++; waiting = null; ask(44); }, wait); };
$('source').addEventListener('input', () => { change(); for (const one of $('models').children) one.setAttribute('aria-pressed', 'false'); });
$('models').append(...Object.entries(NAMES).map(([key, name]) => { const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name }); one.addEventListener('click', () => { $('source').value = texts[key]; for (const each of $('models').children) each.setAttribute('aria-pressed', String(each === one)); zoom = 1; change(0); }); return one; }));
$('words').append(...WORDS.map(([name, text]) => {
  const one = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
  one.addEventListener('click', () => { const area = $('source'); area.value = `${area.value.trimEnd()}\n${text}\n`; area.scrollTop = area.scrollHeight; area.dispatchEvent(new Event('input')); });
  return one;
}));
$('save').addEventListener('click', () => { const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([stl(shape)], { type: 'model/stl' })), download: 'slopcad.stl' }); link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); });
if (gl) {
  wake(); requestAnimationFrame(draw);
  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault()); canvas.addEventListener('webglcontextrestored', () => { wake(); if (shape) put(shape); });
  $('models').firstElementChild.click();
} else { $('said').textContent = 'この画面では、立体を見せられません（WebGL 2 が使えません）。'; for (const one of document.querySelectorAll('button, textarea')) one.disabled = true; }
