// 卓の中で起きる演出の、部品。光る膜、粒、輪と、カメラや牌の動かし方。
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Points, Quaternion, RingGeometry, ShaderMaterial, Vector3,
  type Group, type Material, type PerspectiveCamera, type PointLight,
} from 'three';

export interface Pose { at: Vector3; turn: Quaternion; size: number; held: boolean }
/** 1 コマ分の舞台。tiles は写しなので、好きに動かしていい */
export interface Cast {
  t: number; life: number; tier: number;
  /** いちばん大きな音が鳴る秒数。そこで、舞ったり、撃ったりする */
  cue: number;
  /** 何回、叩きつけるか。または、心臓が何回鳴るか、ものがいくつ出るか */
  beats: number;
  /** 終わっても、次の演出までそのまま待つ。false なら、最後に、元の場所へ戻る */
  hold: boolean;
  /** 画面の高さ。粒の大きさに使う */
  tall: number;
  /** 始まったときのカメラ。前の演出から続くときは、そこから動く */
  start: { position: Vector3; quaternion: Quaternion };
  /** あがり牌の、元の場所 */
  seat: Pose;
  /** あがり牌の番号 */
  hero: number;
  /** あがった手の、牌の番号。鳴いた牌と、あがり牌も入れる */
  hand: readonly number[];
  tiles: Pose[];
  /** ふだんのカメラと、この演出だけのカメラ */
  home: PerspectiveCamera; eye: PerspectiveCamera;
  /** 牌のまわりを照らす灯り。2 つ */
  lights: readonly PointLight[];
  /** 部屋の明るさ。1 がふだん */
  room: (bright: number) => void;
  /** 動きを減らす設定。カメラも牌も、動かさない */
  still: boolean;
}
/** still は、動きを減らす設定で見せる 1 枚が、全体のどこか（0 から 1）。 */
export interface Act { readonly props: Group; readonly still: number; draw(cast: Cast): void }

export const TURN = Math.PI * 2;
export const UP = new Vector3(0, 1, 0);
export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
export const span = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
export const mix = (a: number, b: number, p: number) => a + (b - a) * p;
export const out = (p: number) => 1 - (1 - p) ** 3;
export const both = (p: number) => p * p * p * (p * (p * 6 - 15) + 10);
/** いつも同じ、ばらばらな数 */
export const dice = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

// ---- 部品 ----

export const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  vec3 rainbow(float x) { return 0.55 + 0.45 * cos(6.2832 * (x + vec3(0.0, 0.33, 0.67))); }`;
/** 足し算で光る膜。force が 0 なら見えない */
export function light(fragment: string, extra: Record<string, { value: unknown }> = {}) {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, force: { value: 0 }, color: { value: new Color(0xffffff) }, ...extra },
    vertexShader: 'varying vec2 at; varying vec3 side; varying vec3 see; void main() { at = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); side = normalize(normalMatrix * normal); see = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 at; varying vec3 side; varying vec3 see; uniform float time; uniform float force; uniform vec3 color; ${NOISE} void main() { ${fragment} }`,
  });
}
export const set = (mesh: { material: unknown }, values: Record<string, number>) => { const { uniforms } = mesh.material as ShaderMaterial; for (const [name, value] of Object.entries(values)) uniforms[name]!.value = value; };

/** 粒。1 粒ずつの動きは、絵の部品（GPU）の中で計算するので、何百あっても軽い。move は、seed（4 つの乱数）と time から、場所 p と、明るさ glow を決める。虹にするときの色は hue で変えられる */
export function sparks(count: number, move: string, size: number) {
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  shape.setAttribute('seed', new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => dice(i + 1)), 4));
  const skin = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, force: { value: 0 }, tall: { value: 800 }, color: { value: new Color(0xffffff) }, party: { value: 0 } },
    vertexShader: `attribute vec4 seed; uniform float time; uniform float force; uniform float tall; uniform float party; uniform vec3 color; varying vec4 tint; ${NOISE}
      void main() { vec3 p = vec3(0.0); float glow = 1.0; float hue = seed.z; ${move}
        vec4 seen = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * seen;
        gl_PointSize = clamp(${size.toFixed(2)} * (0.5 + seed.w) * tall / -seen.z, 1.5, 60.0);
        tint = vec4(mix(color, rainbow(hue), party), glow * force); }`,
    fragmentShader: 'varying vec4 tint; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.8); gl_FragColor = vec4(mix(tint.rgb, vec3(1.0), a * 0.7), a * tint.a); }',
  });
  const points = new Points(shape, skin);
  points.frustumCulled = false;
  return points;
}
/** いつもカメラを向く、丸い光 */
export const halo = () => new Mesh(new PlaneGeometry(1, 1), light('float d = length(at - 0.5) * 2.0; gl_FragColor = vec4(mix(color, vec3(1.0), pow(max(0.0, 1.0 - d), 4.0)), pow(max(0.0, 1.0 - d), 2.2) * force);'));
/** 卓の上を広がる輪 */
export const wave = () => { const ring = new Mesh(new RingGeometry(0.72, 1, 96, 1), light('float r = length(at - 0.5) * 2.0; float edge = smoothstep(0.72, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r)); gl_FragColor = vec4(mix(color, vec3(1.0), edge * 0.4), edge * force);')); ring.rotation.x = -Math.PI / 2; return ring; };

export const dye = (mesh: { material: unknown }, color: number) => { ((mesh.material as ShaderMaterial).uniforms.color!.value as Color).set(color); };

// ---- カメラと牌 ----

/** カメラを、at のまわりの、向き（0 が自分の席から）、見下ろす角度、距離のところへ動かす。p は近づく進み、leave は帰る進み。縦長の画面では、その分だけ引く */
export function look({ eye, home, start, still }: Cast, at: Vector3, way: number, down: number, far: number, p: number, leave: number) {
  eye.position.copy(home.position);
  eye.quaternion.copy(home.quaternion);
  if (still) return;
  const back = far * Math.max(1, 1.02 / home.aspect) ** 0.82;
  const to = new Vector3(Math.sin(way) * Math.cos(down), Math.sin(down), Math.cos(way) * Math.cos(down)).multiplyScalar(back).add(at);
  const facing = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(to, at, UP));
  eye.position.copy(start.position).lerp(to, p).lerp(home.position, leave);
  eye.quaternion.copy(start.quaternion).slerp(facing, p).slerp(home.quaternion, leave);
}
/** あがり牌の演出での、牌の大きさ。表が読めるだけにして、大きく見せるために止まらない */
export const SIZE = 1.7;
/** あがり牌を、元の場所へ帰す */
export function rest({ tiles, hero, seat }: Cast, leave: number) {
  const won = tiles[hero]!;
  won.at.lerp(seat.at, leave);
  won.turn.slerp(seat.turn, leave);
  won.size = mix(won.size, seat.size, leave);
}
/** 牌の表を、カメラへ向ける */
export const facing = (eye: PerspectiveCamera, at: Vector3, tilt = 0) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye.position, at, UP)).multiply(new Quaternion().setFromEuler(new Euler(0, 0, tilt)));
/** 手牌は、演出のあいだ、画面の下へよける */
export function clear({ tiles, hero, home, still }: Cast, p: number) {
  if (still) return;
  const down = new Vector3(0, -6 * p, 0).applyQuaternion(home.quaternion);
  for (const [i, tile] of tiles.entries()) if (tile.held && i !== hero) tile.at.add(down);
}

/** あがり牌とカメラのあいだに入った牌を、横へよける。何であがったかが、いつも見えるようにする。p が 1 なら、すっかりよける */
export function part({ tiles, hero, eye, still }: Cast, p: number) {
  if (still || p <= 0) return;
  eye.updateMatrixWorld();
  const inside = eye.matrixWorld.clone().invert();
  const won = tiles[hero]!.at.clone().applyMatrix4(inside);
  const wide = tiles[hero]!.size * 0.95;
  for (const [i, tile] of tiles.entries()) {
    if (i === hero || tile.held || !tile.size || tile.at.y < 0) continue;
    const at = tile.at.clone().applyMatrix4(inside);
    const near = at.z / won.z;
    if (near > 1.02 || near <= 0) continue;
    // 手前ほど大きく見えるので、牌の大きさの分だけ余計によける
    const room = (wide * near + 0.8) * p;
    const [dx, dy] = [at.x - won.x * near, at.y - won.y * near];
    const far = Math.hypot(dx, dy * 0.85);
    if (far >= room) continue;
    const way = dx < 0 ? -1 : 1;
    at.x = won.x * near + way * Math.sqrt(Math.max(0, room * room - (dy * 0.85) ** 2));
    tile.at.copy(at.applyMatrix4(eye.matrixWorld));
  }
}

/** 同じ形を、たくさん並べる。place は i 番目の場所。大きさを 0 にすると消える */
export function crowd(shape: BufferGeometry, skin: Material, count: number) {
  const mesh = new InstancedMesh(shape, skin, count);
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  const place = (i: number, at: Vector3, turn: Quaternion, size: Vector3 | number) => mesh.setMatrixAt(i, matrix.compose(at, turn, typeof size === 'number' ? new Vector3(size, size, size) : size));
  return { mesh, place, done: () => { mesh.instanceMatrix.needsUpdate = true; } };
}
export const around = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
export const bend = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z));
export const AHEAD = new Vector3(0, 0, 1);
/** 演出で動かしてよい牌か。手牌、山から消えた牌、あがり牌は動かさない */
export const loose = ({ hero, still }: Cast, tile: Pose, i: number) => !still && i !== hero && !tile.held && tile.size > 0 && tile.at.y >= 0;
