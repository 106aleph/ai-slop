// 卓の中で起きる演出。平らな絵は重ねず、本物の牌、光、カメラを動かす。
// どれも、始まってからの秒数だけで決まる。途中で飛ばしても、牌は元の場所に戻る。
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, PlaneGeometry, Points, Quaternion, RingGeometry, ShaderMaterial, Vector3,
  type PerspectiveCamera, type PointLight,
} from 'three';

export interface Pose { at: Vector3; turn: Quaternion; size: number; held: boolean }
/** 1 コマ分の舞台。tiles は写しなので、好きに動かしていい */
export interface Cast {
  t: number; life: number; tier: number;
  /** いちばん大きな音が鳴る秒数。そこで、舞ったり、撃ったりする */
  cue: number;
  /** 何回、叩きつけるか。または、心臓が何回鳴るか */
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

const TURN = Math.PI * 2;
const UP = new Vector3(0, 1, 0);
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const span = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const out = (p: number) => 1 - (1 - p) ** 3;
const both = (p: number) => p * p * p * (p * (p * 6 - 15) + 10);
/** いつも同じ、ばらばらな数 */
const dice = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

// ---- 部品 ----

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  vec3 rainbow(float x) { return 0.55 + 0.45 * cos(6.2832 * (x + vec3(0.0, 0.33, 0.67))); }`;
/** 足し算で光る膜。force が 0 なら見えない */
function light(fragment: string, extra: Record<string, { value: unknown }> = {}) {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, force: { value: 0 }, color: { value: new Color(0xffffff) }, ...extra },
    vertexShader: 'varying vec2 at; varying vec3 side; varying vec3 see; void main() { at = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); side = normalize(normalMatrix * normal); see = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 at; varying vec3 side; varying vec3 see; uniform float time; uniform float force; uniform vec3 color; ${NOISE} void main() { ${fragment} }`,
  });
}
const set = (mesh: { material: unknown }, values: Record<string, number>) => { const { uniforms } = mesh.material as ShaderMaterial; for (const [name, value] of Object.entries(values)) uniforms[name]!.value = value; };

/** 粒。1 粒ずつの動きは、絵の部品（GPU）の中で計算するので、何百あっても軽い。move は、seed（4 つの乱数）と time から、場所 p と、明るさ glow を決める */
function sparks(count: number, move: string, size: number) {
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  shape.setAttribute('seed', new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => dice(i + 1)), 4));
  const skin = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, force: { value: 0 }, tall: { value: 800 }, color: { value: new Color(0xffffff) }, party: { value: 0 } },
    vertexShader: `attribute vec4 seed; uniform float time; uniform float force; uniform float tall; uniform float party; uniform vec3 color; varying vec4 tint; ${NOISE}
      void main() { vec3 p = vec3(0.0); float glow = 1.0; ${move}
        vec4 seen = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * seen;
        gl_PointSize = clamp(${size.toFixed(2)} * (0.5 + seed.w) * tall / -seen.z, 1.5, 60.0);
        tint = vec4(mix(color, rainbow(seed.z), party), glow * force); }`,
    fragmentShader: 'varying vec4 tint; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.8); gl_FragColor = vec4(mix(tint.rgb, vec3(1.0), a * 0.7), a * tint.a); }',
  });
  const points = new Points(shape, skin);
  points.frustumCulled = false;
  return points;
}
/** いつもカメラを向く、丸い光 */
const halo = () => new Mesh(new PlaneGeometry(1, 1), light('float d = length(at - 0.5) * 2.0; gl_FragColor = vec4(mix(color, vec3(1.0), pow(max(0.0, 1.0 - d), 4.0)), pow(max(0.0, 1.0 - d), 2.2) * force);'));
/** 卓の上を広がる輪 */
const wave = () => { const ring = new Mesh(new RingGeometry(0.72, 1, 96, 1), light('float r = length(at - 0.5) * 2.0; float edge = smoothstep(0.72, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r)); gl_FragColor = vec4(mix(color, vec3(1.0), edge * 0.4), edge * force);')); ring.rotation.x = -Math.PI / 2; return ring; };

const dye = (mesh: { material: unknown }, color: number) => { ((mesh.material as ShaderMaterial).uniforms.color!.value as Color).set(color); };

// ---- カメラと牌 ----

/** カメラを、at のまわりの、向き（0 が自分の席から）、見下ろす角度、距離のところへ動かす。p は近づく進み、leave は帰る進み。縦長の画面では、その分だけ引く */
function look({ eye, home, start, still }: Cast, at: Vector3, way: number, down: number, far: number, p: number, leave: number) {
  eye.position.copy(home.position);
  eye.quaternion.copy(home.quaternion);
  if (still) return;
  const back = far * Math.max(1, 1.02 / home.aspect) ** 0.82;
  const to = new Vector3(Math.sin(way) * Math.cos(down), Math.sin(down), Math.cos(way) * Math.cos(down)).multiplyScalar(back).add(at);
  const facing = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(to, at, UP));
  eye.position.copy(start.position).lerp(to, p).lerp(home.position, leave);
  eye.quaternion.copy(start.quaternion).slerp(facing, p).slerp(home.quaternion, leave);
}
/** あがり牌を、元の場所へ帰す */
function rest({ tiles, hero, seat }: Cast, leave: number) {
  const won = tiles[hero]!;
  won.at.lerp(seat.at, leave);
  won.turn.slerp(seat.turn, leave);
  won.size = mix(won.size, seat.size, leave);
}
/** 牌の表を、カメラへ向ける */
const facing = (eye: PerspectiveCamera, at: Vector3, tilt = 0) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye.position, at, UP)).multiply(new Quaternion().setFromEuler(new Euler(0, 0, tilt)));
/** 手牌は、演出のあいだ、画面の下へよける */
function clear({ tiles, hero, home, still }: Cast, p: number) {
  if (still) return;
  const down = new Vector3(0, -6 * p, 0).applyQuaternion(home.quaternion);
  for (const [i, tile] of tiles.entries()) if (tile.held && i !== hero) tile.at.add(down);
}

/** あがり牌とカメラのあいだに入った牌を、横へよける。何であがったかが、いつも見えるようにする。p が 1 なら、すっかりよける */
function part({ tiles, hero, eye, still }: Cast, p: number) {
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

// ---- 確定。卓じゅうの牌が舞い上がって、あがり牌のまわりに集まる ----

/** 舞う牌の行き先。手の高さで、形が違う。home は元の場所、age は舞い始めてからの秒数 */
type Shape = (i: number, home: Vector3, age: number, center: Vector3, eye: PerspectiveCamera) => { at: Vector3; turn: Quaternion };
const around = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const bend = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z));
const AHEAD = new Vector3(0, 0, 1);
export const SHAPES: Readonly<Record<number, Shape>> = {
  // 満貫: 波。その場で跳ねて、うねりが外へ広がる
  2: (_i, home, age) => {
    const wave = Math.sin(age * 5.2 - Math.hypot(home.x, home.z) * 0.5);
    return { at: home.clone().setY(1.1 + (1 + wave) * 1.7), turn: around(new Vector3(home.z, 0, -home.x).normalize(), wave * 0.7).multiply(bend(-Math.PI / 2, 0, 0)) };
  },
  // 跳満: 2 本の輪。かたむいて、逆向きに回る
  3: (i, _home, age, center) => {
    const k = i % 2;
    const a = (i / 136) * TURN + age * (k ? -0.95 : 0.95);
    const r = 6.6 + k * 1.9;
    const tilt = around(AHEAD, k ? 0.42 : -0.34);
    return { at: new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(tilt).add(center), turn: tilt.multiply(around(UP, Math.PI / 2 - a)) };
  },
  // 倍満: 渦。3 つの層が、ばらばらの速さで回る
  4: (i, home, age) => {
    const layer = i % 3;
    const r = 6.3 + layer * 2.1 + dice(i + 2) * 1.2;
    const a = Math.atan2(home.z, home.x) + age * (1.5 - layer * 0.28) * (layer === 1 ? -1 : 1);
    return { at: new Vector3(Math.cos(a) * r, 2.2 + dice(i + 3) * 7.2 + Math.sin(age * 2 + i) * 0.3, Math.sin(a) * r), turn: bend(dice(i + 7) * TURN + age * 2.4, a, dice(i + 9) * TURN + age * 1.7) };
  },
  // 三倍満: 竜巻。上へ行くほど広がって、ねじれながら昇る
  5: (i, _home, age) => {
    const q = (i / 136 + age * 0.13) % 1;
    const a = q * TURN * 4.5 + age * 2.3 + (i % 2) * Math.PI;
    const r = 4.6 + q * q * 7;
    return { at: new Vector3(Math.cos(a) * r, 0.6 + q * 13, Math.sin(a) * r), turn: bend(0, Math.PI / 2 - a, 0.5) };
  },
  // 役満: 大輪の花。あがり牌の後ろで、花びらの輪が、かわるがわる逆に回る
  6: (i, _home, age, center, eye) => {
    const ring = i % 4;
    const a = (Math.floor(i / 4) / 34) * TURN + age * (ring % 2 ? -0.4 : 0.4);
    const r = 3.7 + ring * 1.75 + Math.sin(a * 8) * 0.35 + Math.sin(age * 2.6 - ring) * 0.25;
    return { at: new Vector3(Math.cos(a) * r, Math.sin(a) * r, -2.6 - ring * 0.5).applyQuaternion(eye.quaternion).add(center), turn: eye.quaternion.clone().multiply(around(AHEAD, a - Math.PI / 2)) };
  },
};
/** 満貫以上の手であがった瞬間。cue 秒後に、いちばん大きな音が鳴る */
function soar(): Act {
  const props = new Group();
  const gather = sparks(260, 'float q = fract(seed.x + time * 0.9); float a = seed.y * 6.2832 + q * 2.0; float r = (1.0 - q) * (5.0 + seed.z * 7.0); p = vec3(cos(a) * r, (seed.w - 0.4) * 5.0 * (1.0 - q), sin(a) * r); glow = q * (1.0 - step(0.97, q));', 0.2);
  const rise = sparks(420, 'float q = fract(seed.x + time * (0.22 + seed.y * 0.25)); float a = seed.y * 6.2832 + time * 2.2 + q * 5.0; float r = 2.6 + seed.z * 7.5; p = vec3(cos(a) * r, q * 13.0 - 3.5, sin(a) * r); glow = sin(q * 3.1416);', 0.26);
  const back = halo();
  const column = new Mesh(new CylinderGeometry(2.2, 3.4, 16, 40, 1, true), light('float n = noise(vec2(at.x * 22.0, at.y * 2.0 - time * 3.2)); float rim = pow(1.0 - abs(dot(side, see)), 1.2); vec3 c = rainbow(at.x * 2.0 + at.y * 0.6 - time * 0.5); gl_FragColor = vec4(c, force * (0.16 + 0.55 * n * n) * (0.35 + rim) * pow(1.0 - at.y, 1.1));'));
  const waves = Array.from({ length: 6 }, wave);
  props.add(gather, rise, back, column, ...waves);
  return { props, still: 0.6, draw(cast) {
    const { t, life, cue, beats, hold, tier, tiles, hero, eye, lights, room, still, tall } = cast;
    const strong = clamp((tier - 1) / 5);
    const fade = 1 - both(span(t, life - 0.55, life));
    const leave = hold ? 0 : 1 - fade;
    const up = still ? 1 : both(span(t, 0, cue));
    const open = out(span(t, cue, cue + 0.6));
    const won = tiles[hero]!;
    const top = new Vector3(0, 5.6, 0.6);
    const center = won.at.clone().lerp(top, up);
    // ゆっくり回り込みながら、近づく
    look(cast, center.clone().lerp(top, 0.5).add(new Vector3(0, -0.5, 0)), -0.5 + 1.15 * both(span(t, 0, life)), 0.5, mix(26, 19, out(span(t, 0, cue + 0.5))), both(span(t, 0, Math.max(1, cue))), leave);
    clear(cast, both(span(t, 0, 0.5)) * (1 - leave));
    room(mix(1, mix(0.34, 1, leave), up));

    // あがり牌。回りながら昇って、大きな音のところで、こちらを向く。叩きつけるたびに、どくんと大きくなる
    const spin = still ? 0 : (1 - out(span(t, 0, cue + 0.12))) * TURN * 2.5;
    let beat = 0;
    if (!still) for (let n = 0; n < Math.max(1, beats); n++) if (t > cue + n * 0.9) beat = Math.exp(-(t - cue - n * 0.9) * 5);
    won.held = false;
    won.at.copy(center);
    won.at.y += still ? 0 : Math.sin(t * 2.2) * 0.14 * open;
    won.turn.slerp(facing(eye, won.at, still ? 0 : Math.sin(t * 1.7) * 0.06 * open).multiply(around(UP, spin)), up);
    won.size = mix(won.size, 3.1, up) * (1 + beat * 0.3);

    // ほかの牌。近いものから順に浮いて、形になって、最後に元の場所へ落ちる
    const shape = SHAPES[clamp(tier, 2, 6)]!;
    if (!still) for (const [i, tile] of tiles.entries()) {
      if (i === hero || tile.held || !tile.size || tile.at.y < 0) continue;
      const late = cue + Math.hypot(tile.at.x, tile.at.z) * 0.022 + dice(i) * 0.12;
      const p = both(span(t, late, late + 0.75)) * (1 - both(span(t, life - 0.75 - dice(i + 5) * 0.2, life - 0.06)));
      if (!p) continue;
      const to = shape(i, tile.at, t - late, won.at, eye);
      tile.at.lerp(to.at, p);
      tile.turn.slerp(to.turn, p);
    }
    part(cast, both(span(t, cue, cue + 0.6)) * fade);

    // 灯り。下から金色、そのあと虹色。本物の灯りなので、舞う牌も、卓も染まる
    lights[0]!.position.copy(eye.position).sub(center).setLength(3.8).add(center).add(new Vector3(0, -1.9, 0));
    lights[0]!.color.set(0xffc24a);
    lights[0]!.intensity = (170 * up + beat * 260) * (1 - leave);
    lights[1]!.position.set(Math.cos(t * 1.8) * 5, 3.5, Math.sin(t * 1.8) * 5);
    lights[1]!.color.setHSL((t * 0.28) % 1, 1, 0.6);
    lights[1]!.intensity = open * (130 + strong * 220) * fade;

    gather.position.copy(center);
    set(gather, { time: t, force: up * (1 - span(t, cue, cue + 0.3)) * 1.1, tall });
    rise.position.set(0, 2, 0);
    set(rise, { time: t, force: open * (0.5 + strong * 0.6) * fade, tall, party: 1 });
    column.position.set(center.x, 7.5, center.z);
    set(column, { time: t, force: open * (0.35 + strong * 0.65) * fade });
    back.position.copy(center).addScaledVector(center.clone().sub(eye.position).normalize(), 2.4);
    back.quaternion.copy(eye.quaternion);
    back.scale.setScalar(9 + beat * 9);
    dye(back, 0xffb640);
    set(back, { force: (up * 0.5 + beat * 0.6) * (1 - leave) });
    for (const [i, ring] of waves.entries()) {
      const born = cue + i * 0.9;
      const q = i < Math.max(1, beats) ? span(t, born, born + 0.9) : 0;
      ring.position.set(0, 0.12 + i * 0.02, 0);
      ring.scale.setScalar(0.5 + out(q) * 19);
      (ring.material.uniforms.color!.value as Color).setHSL((0.11 + i * 0.3) % 1, 1, 0.6);
      set(ring, { force: q > 0 && q < 1 ? (1 - q) * 1.2 : 0 });
    }
    rest(cast, leave);
  } };
}

// ---- ため。心臓の音に合わせて、あがり牌へ寄っていく ----

/** beats 回の鼓動のあと、cue 秒から、光を吸い込む */
function swell(): Act {
  const props = new Group();
  const pull = sparks(380, 'float q = fract(seed.x + time * 1.25); float a = seed.y * 6.2832 + q * 2.6; float b = (seed.z - 0.5) * 2.6; float r = pow(1.0 - q, 1.3) * (4.0 + seed.w * 7.0); p = vec3(cos(a) * cos(b), sin(b), sin(a) * cos(b)) * r; glow = q;', 0.2);
  const back = halo();
  const rings = Array.from({ length: 6 }, wave);
  props.add(pull, back, ...rings);
  return { props, still: 0.5, draw(cast) {
    const { t, life, cue, beats, hold, tier, tiles, hero, eye, lights, room, still, tall } = cast;
    const leave = hold ? 0 : both(span(t, life - 0.4, life));
    const here = 1 - leave;
    const near = still ? 1 : both(span(t, 0, 0.45));
    const drawn = still ? 1 : both(span(t, cue, life));
    const gap = beats ? cue / beats : 1;
    const beat = still || !beats || t > cue + 0.3 ? 0 : Math.exp(-(t % gap) * 7);
    const center = new Vector3(0, 4.6, 0.6);
    look(cast, center, 0.3 - 0.3 * both(span(t, 0, life)), 0.38, mix(19, 11.5, both(span(t, 0, life))) - beat * 0.35, near, leave);
    clear(cast, here);
    room(mix(0.34, 0.2, drawn) * here + leave);
    const won = tiles[hero]!;
    won.held = false;
    won.at.lerp(center, near);
    if (!still) { won.at.x += Math.sin(t * 84) * 0.045 * drawn * here; won.at.y += Math.cos(t * 91) * 0.045 * drawn * here; }
    won.turn.slerp(facing(eye, won.at), near);
    won.size = mix(won.size, 3, near) * (1 + beat * 0.16);
    lights[0]!.position.copy(won.at).add(new Vector3(0, 0.5, 3));
    lights[0]!.color.set(0xffd9a0);
    lights[0]!.intensity = (34 + beat * 70 + drawn * 40) * near * here;
    lights[1]!.position.copy(won.at).add(new Vector3(0, -3, -2));
    lights[1]!.color.set(0xff3b3b);
    lights[1]!.intensity = (beat * 260 + drawn * 60 * (tier - 1)) * here;
    pull.position.copy(won.at);
    dye(pull, 0xffc65a);
    set(pull, { time: t, force: drawn * here, tall, party: tier > 3 ? 1 : 0 });
    back.position.copy(won.at).addScaledVector(won.at.clone().sub(eye.position).normalize(), 2);
    back.quaternion.copy(eye.quaternion);
    back.scale.setScalar(7 + beat * 3 + drawn * 3);
    dye(back, 0xff7a3a);
    set(back, { force: (beat * 0.5 + drawn * 0.7) * here });
    for (const [i, ring] of rings.entries()) {
      const q = i < beats ? span(t, i * gap, i * gap + 0.7) : 0;
      ring.position.set(0, 0.1 + i * 0.01, 0.6);
      ring.scale.setScalar(1 + out(q) * 12);
      dye(ring, 0xff5a4a);
      set(ring, { force: q > 0 && q < 1 ? 1 - q : 0 });
    }
    rest(cast, leave);
  } };
}

// ---- 中。卓を横切るビーム。通り道の牌が、吹き飛ぶ ----

/** cue 秒後に撃つ */
function beam(): Act {
  const props = new Group();
  const LONG = 60;
  // 太さの違う筒を重ねる。根元が原点で、+x へ伸びる
  const tube = (r: number, body: string) => { const shape = new CylinderGeometry(r, r, LONG, 32, 1, true); shape.rotateZ(-Math.PI / 2); shape.translate(LONG / 2, 0, 0); return new Mesh(shape, light(body)); };
  const core = tube(0.3, 'gl_FragColor = vec4(vec3(1.0, 0.96, 0.9), force * smoothstep(0.0, 0.5, abs(dot(side, see))));');
  const flame = tube(0.95, 'float n = noise(vec2(at.y * 46.0 + time * 40.0, at.x * 9.0)); float d = abs(dot(side, see)); gl_FragColor = vec4(mix(vec3(1.0, 0.06, 0.03), vec3(1.0, 0.6, 0.25), n * d), force * d * d * (0.55 + 0.7 * n));');
  const sheath = tube(1.9, 'float n = noise(vec2(at.y * 22.0 + time * 26.0, at.x * 5.0 + time * 2.0)); float d = abs(dot(side, see)); gl_FragColor = vec4(1.0, 0.1, 0.05, force * pow(d, 3.0) * (0.2 + 0.5 * n));');
  // 卓に映る、赤い照り返し
  const floor = new Mesh(new PlaneGeometry(LONG, 7).rotateX(-Math.PI / 2).translate(LONG / 2, 0, 0), light('float d = abs(at.y - 0.5) * 2.0; gl_FragColor = vec4(1.0, 0.16, 0.06, force * pow(1.0 - d, 2.0) * (0.75 + 0.25 * noise(vec2(at.x * 40.0 + time * 30.0, 1.0))));'));
  const rings = Array.from({ length: 5 }, () => { const ring = wave(); ring.rotation.set(0, Math.PI / 2, 0); return ring; });
  const pull = sparks(320, 'float q = fract(seed.x + time * 1.5); float a = seed.y * 6.2832 + q * 3.5; float r = pow(1.0 - q, 1.4) * (3.0 + seed.z * 5.0); p = vec3((1.0 - q) * (1.0 + seed.w * 5.0), cos(a) * r, sin(a) * r); glow = q;', 0.2);
  const spray = sparks(520, 'float q = fract(seed.x + time * (1.1 + seed.y)); float a = seed.y * 40.0; float r = q * (0.6 + seed.z * 4.6); p = vec3(q * (8.0 + seed.w * 26.0), cos(a) * r - q * q * 1.5, sin(a) * r); glow = 1.0 - q;', 0.2);
  const ball = halo();
  const barrel = new Group();
  barrel.add(core, flame, sheath, ...rings, pull, spray);
  props.add(barrel, floor, ball);
  return { props, still: 0.62, draw(cast) {
    const { t, life, cue, tier, hold, tiles, hero, eye, lights, room, still, tall } = cast;
    const strong = clamp((tier - 1) / 5);
    const charge = span(t, 0.1, cue);
    const since = t - cue;
    const stop = life - 0.42;
    const on = since > 0 ? out(span(since, 0, 0.07)) * (1 - both(span(t, stop - 0.35, stop))) : 0;
    const leave = hold ? 0 : both(span(t, stop, life));
    // 牌は、卓の左の奥に立って、右の手前へ撃つ
    // 縦長の画面では、真ん中に寄せる
    const slim = clamp((1.2 - eye.aspect) / 0.7);
    const muzzle = new Vector3(mix(-7.6, -4.6, slim), 2.3, -2.6);
    const way = new Vector3(1, 0.012, 0.3).normalize();
    const set0 = out(span(t, 0, 0.34));
    const won = tiles[hero]!;
    // 光の筋と、牌の表の両方が見えるところから。撃ったら、押されるように少し引く
    look(cast, new Vector3(mix(-1.6, -2.2, slim), 1.6, -0.4), mix(0.42, 0.78, both(span(t, 0, life))), 0.34, mix(15.5, 20, out(span(since, 0, 0.5))), both(span(t, 0, 0.4)), leave);
    if (!still && on) { const shake = 0.07 * on * (1 - span(since, 0, 0.9)); eye.position.x += Math.sin(t * 61) * shake; eye.position.y += Math.cos(t * 73) * shake; }
    clear(cast, 1 - leave);
    room(mix(mix(1, 0.3, both(span(t, 0, 0.35))), 1, leave));

    won.held = false;
    const kick = since > 0 ? Math.exp(-since * 5) * 1.1 : 0;
    won.at.lerp(muzzle, still ? 1 : set0);
    won.at.addScaledVector(way, -kick);
    if (!still && since < 0) { won.at.x += Math.sin(t * 90) * 0.05 * charge; won.at.y += Math.cos(t * 83) * 0.05 * charge; }
    // 牌の表が、撃つ先を向く。「中」が読めるように、少しだけこちらへ開く
    const aim = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way.clone().add(new Vector3(0, 0.02, 0.62)).normalize());
    won.turn.slerp(aim.multiply(new Quaternion().setFromAxisAngle(UP, (1 - set0) * TURN)), still ? 1 : set0);
    won.size = mix(won.size, 2.7, set0) * (1 + 0.08 * charge);

    // 通り道の牌は、光が届いた順に、回りながら吹き飛ぶ。消える前に、元の場所へ戻る
    if (!still && since > 0) for (const [i, tile] of tiles.entries()) {
      if (i === hero || tile.held || !tile.size || tile.at.y < 0) continue;
      const rel = tile.at.clone().sub(muzzle);
      const along = rel.x * way.x + rel.z * way.z;
      const side = rel.z * way.x - rel.x * way.z;
      if (along < -1 || Math.abs(side) > 5.2) continue;
      const near = 1 - Math.abs(side) / 5.2;
      const q = since - along * 0.012 - (1 - near) * 0.12;
      if (q <= 0) continue;
      const home = both(span(t, stop - 0.3, life - 0.05));
      const force = near * (0.7 + dice(i) * 0.6) * (1 - home);
      tile.at.addScaledVector(way, out(clamp(q / 1.3)) * 9 * force);
      tile.at.z += Math.sign(side || 1) * out(clamp(q / 1.1)) * 6.5 * force;
      tile.at.y += Math.max(0, (11 * q - 6.5 * q * q)) * force;
      tile.turn.multiply(new Quaternion().setFromEuler(new Euler(q * (4 + dice(i + 1) * 9) * force, q * 5 * (dice(i + 2) - 0.5) * force, q * (dice(i + 3) - 0.5) * 12 * force)));
    }

    part(cast, both(span(since, 0, 0.4)) * (1 - leave));

    const face = won.at.clone().addScaledVector(way, 1.15);
    barrel.position.copy(face);
    barrel.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), way);
    const reach = clamp(since / 0.16);
    const thick = on * (1 + 0.12 * Math.sin(t * 50)) * (0.9 + strong * 0.5);
    for (const one of [core, flame, sheath]) { one.scale.set(Math.max(0.001, reach), Math.max(0.001, thick), Math.max(0.001, thick)); set(one, { time: t, force: on }); }
    floor.position.set(face.x, 0.06, face.z);
    floor.rotation.y = -Math.atan2(way.z, way.x);
    floor.scale.set(Math.max(0.001, reach), 1, 0.7 + strong * 0.5);
    set(floor, { time: t, force: on * 0.9 });
    for (const [i, ring] of rings.entries()) {
      const q = (since * 1.5 + i / rings.length) % 1;
      ring.position.set(q * 30, 0, 0);
      ring.scale.setScalar(1.3 + q * 3.4);
      dye(ring, 0xff5a2a);
      set(ring, { force: since > 0 ? on * (1 - q) * 0.9 : 0 });
    }
    for (const one of [pull, spray]) dye(one, 0xff5a34);
    set(pull, { time: t, force: charge * (since > 0 ? 0 : 1) * 1.2, tall });
    set(spray, { time: t, force: on, tall });
    ball.position.copy(face);
    ball.quaternion.copy(eye.quaternion);
    ball.scale.setScalar(since > 0 ? 6.5 * on + 1 : 1 + charge ** 2 * 3.6 + Math.sin(t * 40) * 0.15);
    dye(ball, 0xff3018);
    set(ball, { force: since > 0 ? on : charge });
    lights[0]!.position.copy(face).addScaledVector(way, 0.8).add(new Vector3(0, 0.6, 1.2));
    lights[0]!.color.set(0xff3a20);
    lights[0]!.intensity = charge * 90 * (1 - leave) + on * 420;
    lights[1]!.position.copy(face).addScaledVector(way, 9).add(new Vector3(0, 1.4, 0));
    lights[1]!.color.set(0xff4a26);
    lights[1]!.intensity = on * (420 + strong * 260);
    rest(cast, leave);
  } };
}

/** 卓の中で流せる演出。種類ごとに 1 つだけ作って、使い回す */
export const acts = () => ({ 確定: soar(), ため: swell(), 中: beam() });
export type ActName = keyof ReturnType<typeof acts>;
/** 流し方。時間は秒。speed は進む速さ */
export interface Play { hero: number; tier: number; life: number; cue: number; beats?: number; hold?: boolean; speed?: () => number }
