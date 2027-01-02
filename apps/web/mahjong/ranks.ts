// 点数の名前の演出。満貫は桜、跳満は跳ねる鯉、倍満はぶつかる大波、三倍満は日食と竜、役満は金の鳳凰。どれも 3D の卓の中で動く。
// 手が高いほど、長く、動く牌が多く、空の花火も増える。名前が出たあとは、そのまま点数の板の後ろで続く。
import {
  BoxGeometry, type BufferAttribute, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Matrix4, Mesh, MeshStandardMaterial, NormalBlending, PlaneGeometry, Quaternion, SphereGeometry, Vector3,
} from 'three';
import { AHEAD, around, bend, both, clamp, clear, crowd, dice, halo, light, look, loose, mix, out, set, span, sparks, dye, TURN, UP, wave, type Act, type Cast } from './props.ts';
import { back, burst, lamp, narrow, open, solid, v } from './stage.ts';
import type { Sound } from './sound.ts';

interface Cue { at: number; play(sound: Sound): void }
/** show は、名前を見せて、点数の板に替わるまで。hit は、名前が出る時刻。秒で書く */
export const RANKS: Readonly<Record<string, { show: number; hit: number; cues: readonly Cue[] }>> = {
  満貫: { show: 2.8, hit: 1.1, cues: [
    { at: 0.1, play: (s) => { for (const [i, note] of [3, 7, 10, 15, 19, 22].entries()) s.pluck(note, 0.3, s.now + i * 0.14); s.fx('桜', 0.34); } },
    { at: 1.1, play: (s) => { s.crash(0.5); s.fx('満開', 0.5); } },
  ] },
  跳満: { show: 3.5, hit: 1.45, cues: [
    { at: 0.45, play: (s) => { s.drop(0.8); s.wind(0.8, 0.9, -0.6); s.fx('鯉', 0.46, s.now, { pan: -0.5 }); } },
    { at: 1.15, play: (s) => { s.drop(0.9); s.wind(0.8, 1, 0.6); s.fx('鯉', 0.5, s.now, { pan: 0.5 }); } },
    { at: 1.45, play: (s) => { s.taiko(1.2); s.crash(0.7); s.stab([-12, 0, 5, 9, 12], 1, 0.12); s.fx('滝越え', 0.52); } },
    { at: 2.3, play: (s) => { s.drop(1); s.fx('着水', 0.46); } },
  ] },
  倍満: { show: 4.2, hit: 1.9, cues: [
    { at: 0, play: (s) => { s.rumble(2.2, 1); s.wind(2, 1.1, -0.7); s.wind(2, 1.1, 0.7); s.fx('大波', 0.46); } },
    { at: 1.9, play: (s) => { s.boom(); s.crash(1); s.taiko(1.4, -5); s.drop(1.1); s.stab([-24, -12, 0, 4, 7, 12], 1.5, 0.13); s.fx('激突', 0.56); } },
    { at: 2.4, play: (s) => { s.wind(1.8, 0.8); s.fx('引き波', 0.32); } },
  ] },
  三倍満: { show: 5.4, hit: 2.5, cues: [
    { at: 0, play: (s) => { s.rumble(2.6, 0.7); s.voices([-21, -14, -9], 2.8, 0.16); s.fx('日食', 0.44); } },
    { at: 1.4, play: (s) => s.riser(1.1, 0.8) },
    { at: 2.5, play: (s) => { s.gong(1.1); s.boom(); s.crash(1); s.voices([-21, -9, -2, 3, 7, 10], 3, 0.2); s.fx('皆既', 0.56); } },
    { at: 2.9, play: (s) => { s.roar(1.2, 2); s.fx('竜', 0.38, s.now, { pan: -0.4 }); } },
    { at: 4, play: (s) => { s.roar(0.8, -3); s.fx('竜', 0.34, s.now, { pan: 0.4 }); } },
  ] },
  役満: { show: 5.6, hit: 2.2, cues: [
    { at: 0, play: (s) => { s.riser(2.2, 1); s.voices([-12, -5, 0], 2.4, 0.16); s.fx('集まる牌', 0.44); } },
    { at: 2.2, play: (s) => { s.gong(1.2); s.boom(); s.crash(1.1); s.taiko(1.5, -5); s.voices([-12, 0, 4, 7, 12, 16], 3.4, 0.22); s.pearl(1, s.now + 0.2, 4); s.fx('金の翼', 0.6); } },
    { at: 3, play: (s) => { s.boom(s.now, -0.6); s.boom(s.now + 0.3, 0.6); s.fx('光の柱', 0.46); } },
  ] },
};
/** 点数の名前から、演出の名前。2 倍役満なども、役満と同じ */
export const rankOf = (title: string) => Object.hasOwn(RANKS, title) ? title : '役満';

// ---- 花火。点数を出すときに、卓の上で開く ----

const LOOP = 2.8;
const SHELLS = 4;
/** 開き方。手の高さで、形が違う。u は上下、a はぐるりの向きで、b は開いてからの進み（0 から 1）。near は縮めて使う */
const BLOOMS: Readonly<Record<number, string>> = {
  // 満貫より下: 小さな丸
  1: 'p = ball * 2.6 * grow;',
  // 満貫: 丸い大輪
  2: 'p = ball * 4.6 * grow;',
  // 跳満: 芯のまわりに、かたむいた輪
  3: 'p = seed.w < 0.3 ? ball * 1.8 * grow : vec3(cos(a), sin(a) * 0.35 + cos(a + k) * 0.45, sin(a)) * 5.4 * grow;',
  // 倍満: しだれ柳
  4: 'p = ball * vec3(4.6, 3.0, 4.6) * grow; p.y -= b * b * (5.0 + seed.w * 4.0); hue = seed.w * 0.08 - 0.12;',
  // 三倍満: 渦を巻く
  5: 'float arm = floor(seed.w * 5.0) / 5.0 * 6.2832; float far = seed.z; p = vec3(cos(arm + far * 4.0 + b * 3.0), sin(arm + far * 4.0 + b * 3.0), (seed.y - 0.5) * 0.5) * far * 6.2 * grow; hue = far * 0.8 + along.y;',
  // 役満: 二重の大輪が、逆の色で、時間をずらして開く
  6: 'float inner = step(seed.w, 0.45); p = ball * mix(6.8, 3.4, inner) * (1.0 - pow(1.0 - clamp(b * mix(1.0, 1.7, inner), 0.0, 1.0), 3.0)); hue += inner * 0.5; glow *= 0.6 + 0.8 * step(0.5, fract(seed.z * 9.0 + b * 1.5));',
};
/** 空に上がり続ける花火。from 秒から始まる */
class Sky {
  readonly points;
  constructor(tier: number) {
    const bloom = BLOOMS[tier]!;
    this.points = sparks(1100, `float k = floor(seed.x * ${SHELLS}.0); float clock = time / ${LOOP.toFixed(1)} - k / ${SHELLS}.0; float turn = floor(clock); float q = fract(clock);
      vec2 along = fract(vec2(k * 0.37 + turn * 0.618, k * 0.53 + turn * 0.414)); vec3 top = vec3((along.x - 0.5) * 19.0, 8.5 + along.y * 4.5, -5.0 - along.y * 6.0);
      hue = along.x + seed.w * 0.14;
      if (q < 0.25) { float u = q / 0.25; p = vec3(top.x, top.y * (1.0 - (1.0 - u) * (1.0 - u)) - seed.y * 1.6 * (1.0 - u), top.z); glow = step(seed.z, 0.04); }
      else { float b = (q - 0.25) / 0.75; float grow = 1.0 - pow(1.0 - b, 3.0); float a = seed.y * 6.2832; float u = seed.z * 2.0 - 1.0; vec3 ball = vec3(cos(a) * sqrt(1.0 - u * u), u, sin(a) * sqrt(1.0 - u * u)) * (0.82 + seed.w * 0.18);
        glow = pow(1.0 - b, 1.4); ${bloom} p += top; p.y -= b * b * 1.6; }
      glow *= step(0.0, clock) * 1.7;`, 0.62);
  }
  draw({ t, home, tall }: Cast, from: number, force: number) {
    this.points.visible = t > from;
    this.points.scale.setScalar(clamp(home.aspect / 0.9, 0.55));
    set(this.points, { time: Math.max(0, t - from), force, tall, party: 1 });
  }
}
/** 何番目の玉が、何回めに、どこで開くか。絵の部品（GPU）の中の式と、同じ */
const spotOf = (k: number, turn: number) => [(k * 0.37 + turn * 0.618) % 1, (k * 0.53 + turn * 0.414) % 1] as const;
/** 満貫より下: 小さな花火だけ */
function fireworks(): Act {
  const props = new Group();
  const sky = new Sky(1);
  props.add(sky.points);
  const color = new Color();
  return { props, still: 0.3, draw(cast) {
    const { t, life, tiles, home, lights, still, room } = cast;
    const leave = both(span(t, life - 0.6, life));
    const here = 1 - leave;
    look(cast, new Vector3(0, 5.4, -2), still ? 0 : mix(-0.3, 0.3, t / life), 0.24, 31, both(span(t, 0, 0.9)), leave);
    clear(cast, both(span(t, 0, 0.5)) * here);
    room(mix(1, 0.42, both(span(t, 0, 0.5)) * here));
    const size = clamp(home.aspect / 0.9, 0.55);
    sky.draw(cast, 0, here);
    // 開いた花火が、卓と牌を照らして、近くの牌が跳ねる。灯りは 2 つなので、いちばん新しい 2 つの玉に使う
    for (const lamp of lights) lamp.intensity = 0;
    for (let k = 0; k < SHELLS; k++) {
      const clock = t / LOOP - k / SHELLS;
      const since = (clock - Math.floor(clock) - 0.25) * LOOP;
      if (clock < 0 || since < 0 || since > SHELLS / 2 * LOOP / SHELLS) continue;
      const [x, y] = spotOf(k, Math.floor(clock));
      const fade = Math.min(1, since * 6) * (1 - since / (LOOP / 2)) ** 1.5 * here;
      const lamp = lights[k % 2]!;
      lamp.position.set((x - 0.5) * 19 * size, 6.5, -3 - y * 4);
      lamp.color.copy(color.setHSL(x, 0.9, 0.6));
      lamp.intensity = fade * 260;
      for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
        const late = since - Math.hypot(tile.at.x - lamp.position.x, tile.at.z + 4) * 0.022;
        tile.at.y += Math.max(0, Math.sin(span(late, 0, 0.4) * Math.PI)) * 0.55 * here;
      }
    }
  } };
}

/** 満貫: 卓の向こうで、2 本の桜が咲く。花びらが舞って、卓の牌に風が走る */
function cherry(): Act {
  const props = new Group();
  const sky = new Sky(2);
  const bark = solid(0x4a2c20, 0, 0.9);
  const tips: Vector3[] = [];
  const tree = new Group();
  const grow = (from: Vector3, way: Vector3, long: number, thick: number, deep: number, seed: number) => {
    const to = from.clone().addScaledVector(way, long);
    const limb = new Mesh(new CylinderGeometry(thick * 0.62, thick, long, 8).translate(0, long / 2, 0), bark);
    limb.position.copy(from); limb.quaternion.setFromUnitVectors(UP, way);
    tree.add(limb);
    if (!deep) { tips.push(to); return; }
    if (deep < 3) tips.push(to);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TURN + dice(seed + i) * 2;
      const next = way.clone().add(v(Math.cos(a) * 0.72, 0.16, Math.sin(a) * 0.72)).normalize();
      grow(to, next, long * (0.66 + dice(seed + i * 7) * 0.16), thick * 0.6, deep - 1, seed * 3 + i + 1);
    }
  };
  grow(v(0, 0, 0), v(0.08, 1, 0).normalize(), 2.9, 0.42, 3, 1);
  const trees = [tree, tree.clone()];
  const PUFFS = 5;
  const bloom = crowd(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ color: 0xffb7d5, emissive: 0xff7fb4, emissiveIntensity: 0.22, roughness: 0.9, flatShading: true }), tips.length * 2 * PUFFS);
  const petals = sparks(620, 'float q = fract(seed.x + time * (0.14 + seed.y * 0.1)); p = vec3((seed.z - 0.5) * 24.0 + sin(time * 0.9 + seed.w * 12.0) * 1.2 + q * 3.0, 10.5 - q * 10.5, (seed.w - 0.65) * 15.0); glow = sin(q * 3.1416);', 0.3);
  const glow = halo();
  const ring = wave();
  props.add(sky.points, ...trees, bloom.mesh, petals, glow, ring);
  const { show, hit } = RANKS['満貫']!;
  return { props, still: 0.3, draw(cast) {
    const { t, tiles, tall, still } = cast;
    const { here, crew, end, after } = open(cast, { hit, away: show, hero: v(0, 3.7, 3), aim: v(0, 4.6, 0), way: [-0.3, 0], down: [0.34, 0.2], far: [27, 23], dark: 0.5 });
    const x = 6.9 * narrow(cast);
    const size = 1.02 * out(span(t, 0, 0.7)) * here + 0.001;
    for (const [s, one] of trees.entries()) { one.position.set(s ? x : -x, 0, -4.5); one.rotation.y = s * 2.2; one.scale.setScalar(size); }
    let n = 0;
    for (const [s] of trees.entries()) for (const [i, tip] of tips.entries()) for (let k = 0; k < PUFFS; k++) {
      const seed = i * PUFFS + k + s * 999;
      const late = 0.25 + dice(seed) * 0.95;
      const at = tip.clone().add(v(dice(seed + 1) - 0.5, dice(seed + 2) - 0.4, dice(seed + 3) - 0.5).multiplyScalar(1.5)).multiplyScalar(size).applyAxisAngle(UP, s * 2.2).add(trees[s]!.position);
      bloom.place(n++, at, bend(seed, seed * 2, 0), (0.3 + dice(seed + 4) * 0.28) * out(span(t, late, late + 0.5)) * here);
    }
    bloom.done();
    if (!still) for (const i of crew) { const p = span(t, hit + Math.hypot(tiles[i]!.at.x, tiles[i]!.at.z) * 0.05, hit + 0.6 + Math.hypot(tiles[i]!.at.x, tiles[i]!.at.z) * 0.05); tiles[i]!.at.y += Math.sin(p * Math.PI) * 1.3 * here; tiles[i]!.turn.multiply(around(AHEAD, Math.sin(p * Math.PI) * 0.5 * here)); }
    dye(petals, 0xffb0d2); set(petals, { time: t, force: span(t, 0.5, 1.6) * here, tall });
    back(glow, cast, v(0, 5, -12), 32, 0xff8ec0, (0.2 + 0.2 * after) * span(t, 0, 0.8) * here);
    burst(ring, t, hit, 0xffb0d8, here);
    sky.draw(cast, hit + 0.2, 0.8 * here);
    lamp(cast, 0, v(0, 8.5, 6), 0xfff0f4, 170 * here);
    lamp(cast, 1, v(0, 4, -1), 0xff8ab8, (60 + 150 * after) * here);
    end();
  } };
}

/** 跳満: 卓が水面になって、牌でできた 2 匹の大きな鯉が、あがり牌の上を跳び越える */
function carp(): Act {
  const props = new Group();
  const sky = new Sky(3);
  const pond = new Mesh(new PlaneGeometry(34, 34).rotateX(-Math.PI / 2), light('vec2 p = (at - 0.5) * 34.0; float r = length(p); float n = noise(p * 0.9 + vec2(time * 0.5, 0.0)) + noise(p * 2.1 - vec2(0.0, time * 0.6)) * 0.5; float shine = smoothstep(0.85, 1.25, n); gl_FragColor = vec4(mix(vec3(0.0, 0.16, 0.34), vec3(0.55, 0.9, 1.0), shine), force * smoothstep(16.0, 7.0, r));'));
  const splashes = Array.from({ length: 4 }, () => sparks(260, 'float a = seed.x * 6.2832; float q = clamp(time * (0.75 + seed.y * 0.4), 0.0, 1.0); float r = q * (1.0 + seed.z * 4.2); p = vec3(cos(a) * r, sin(q * 3.1416) * (2.2 + seed.w * 4.2), sin(a) * r); glow = (1.0 - q) * step(0.001, time);', 0.34));
  const rings = Array.from({ length: 4 }, wave);
  const glow = halo();
  // 目玉。白目と黒目を、頭の左右に 1 つずつ
  const whites = crowd(new SphereGeometry(0.34, 20, 14), solid(0xffffff, 0.2, 0.2), 4);
  const blacks = crowd(new SphereGeometry(0.2, 16, 12), solid(0x08080c, 0, 0.1), 4);
  props.add(sky.points, pond, ...splashes, ...rings, glow, whites.mesh, blacks.mesh);
  const { show, hit } = RANKS['跳満']!;
  const STARTS = [0.4, 1.1];
  const AIR = 1.9;
  const LOOP = 3.4;
  return { props, still: 0.16, draw(cast) {
    const { t, tiles, tall, still, eye } = cast;
    const { here, crew, sink, end, after } = open(cast, { hit, away: show, hero: v(0, 3.3, 3), aim: v(0, 5, 0), way: [0.35, 0], down: [0.3, 0.17], far: [28, 23], dark: 0.4 });
    sink();
    const wide = 7.4 * narrow(cast);
    for (let k = 0; k < 2; k++) {
      const since = t - STARTS[k]!;
      const turn = Math.max(0, Math.floor(since / LOOP));
      const q = (since - turn * LOOP) / AIR;
      const side = (k + turn) % 2 ? -1 : 1;
      // 飛び出すところと、落ちるところで、水しぶきが上がる
      for (const [n, at] of [0.04, 0.97].entries()) {
        const i = k * 2 + n;
        const age = (q - at) * AIR;
        const x = (n ? 1 : -1) * side * wide;
        splashes[i]!.position.set(x, 0.1, -2 - k * 1.6); dye(splashes[i]!, 0xa8ecff);
        set(splashes[i]!, { time: Math.max(0, age), force: age > 0 && age < 1.5 && since > 0 ? 1.2 * here : 0, tall });
        const p = span(age, 0, 1.3);
        rings[i]!.position.set(x, 0.14 + i * 0.01, -2 - k * 1.6); rings[i]!.scale.setScalar(0.6 + out(p) * 6); dye(rings[i]!, 0x8fe4ff); set(rings[i]!, { force: p > 0 && p < 1 && since > 0 ? (1 - p) * here : 0 });
      }
      const body = crew.filter((_, n) => n % 2 === k);
      const path = (u: number) => v(-Math.cos(u * Math.PI) * side * wide, Math.sin(clamp(u, -0.4, 1.4) * Math.PI) * (8.6 - k * 1.4) + (u < 0 || u > 1 ? -1.2 : 0), -2 - k * 1.6);
      const SHAPE = [2, 4, 5, 6, 6, 6, 5, 4, 3, 2, 4, 6];
      let [row, col] = [0, 0];
      for (const i of body) {
        const many = SHAPE[row] ?? 0;
        if (!many) break;
        const u = clamp(q, -0.3, 1.5) - row * 0.034;
        const [at, next] = [path(u), path(u + 0.01)];
        const ahead = next.clone().sub(at).normalize();
        const across = v(-ahead.y, ahead.x, 0);
        const off = (col - (many - 1) / 2) * (row > 9 ? 0.8 : 0.72);
        // 胴は丸く、尾びれは扇のように開く。白い面と、金の背が混ざって、錦鯉の模様になる
        const round = row > 9 ? 0 : Math.cos((off / (many * 0.42)) * 1.2) * 0.7;
        at.addScaledVector(across, off).add(v(0, 0, round));
        const gold = dice(row * 9 + col * 5 + k * 40) < (k ? 0.72 : 0.42);
        const face = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(v(ahead.y, -ahead.x, 0), ahead, AHEAD)).multiply(around(UP, (gold ? Math.PI : 0) + off * 0.3)).multiply(around(AHEAD, row > 9 ? off * 0.3 : 0));
        const on = still ? 1 : both(span(t, 0.1, 0.4)) * here;
        tiles[i]!.at.lerp(at, on); tiles[i]!.turn.slerp(face, on); tiles[i]!.size = mix(tiles[i]!.size, 1.02, on);
        if (++col >= many) { row++; col = 0; }
      }
      const nose = clamp(q, -0.3, 1.5) - 0.045;
      const ahead = path(nose + 0.01).sub(path(nose)).normalize();
      for (const [n, side2] of [-1, 1].entries()) {
        const at = path(nose).add(v(-ahead.y, ahead.x, 0).multiplyScalar(side2 * 1.15)).add(v(0, 0, 0.95));
        const seen = at.y > 0 ? here : 0.0001;
        whites.place(k * 2 + n, at, bend(0, 0, 0), seen);
        blacks.place(k * 2 + n, at.clone().addScaledVector(ahead, 0.08).add(v(0, 0, 0.2)), bend(0, 0, 0), seen);
      }
    }
    whites.done(); blacks.done();
    pond.position.y = 0.06; set(pond, { time: t, force: span(t, 0, 0.6) * 0.9 * here });
    back(glow, cast, v(0, 5, -11), 30, 0x3ac8ff, (0.2 + 0.2 * after) * span(t, 0, 0.8) * here);
    sky.draw(cast, hit + 0.3, here);
    lamp(cast, 0, eye.position.clone().multiplyScalar(0.45).add(v(0, 5, 0)), 0xfffaf0, 190 * here);
    lamp(cast, 1, v(0, 1.5, -2), 0x3ac8ff, (110 + 190 * after) * here);
    end();
  } };
}

/** 倍満: 卓が海になって、左右から大波が来る。真ん中でぶつかって、しぶきの柱が立つ。卓の牌は、波に乗る */
function billow(): Act {
  const props = new Group();
  const sky = new Sky(4);
  const [ACROSS, DEEP] = [72, 22];
  const shape = new PlaneGeometry(30, 22, ACROSS, DEEP).rotateX(-Math.PI / 2);
  const form = shape.getAttribute('position') as BufferAttribute;
  const sea = new Mesh(shape, new MeshStandardMaterial({ color: 0x0f6fc0, emissive: 0x06407c, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.1, side: DoubleSide, flatShading: true }));
  sea.frustumCulled = false;
  const foam = [-1, 1].map(() => sparks(300, 'float q = fract(seed.x + time * 1.1); p = vec3((seed.y - 0.5) * 2.2, q * 1.8 - q * q * 2.6, (seed.z - 0.5) * 11.0); glow = 1.0 - q;', 0.4));
  const spray = sparks(900, 'float q = clamp(time * (0.5 + seed.y * 0.25), 0.0, 1.0); float a = seed.x * 6.2832; float r = q * (0.6 + seed.z * 7.0); p = vec3(cos(a) * r, 3.0 + q * (17.0 + seed.w * 11.0) - q * q * 27.0, sin(a) * r * 0.6); glow = (1.0 - q * q) * step(0.001, time);', 0.44);
  const glow = halo();
  props.add(sky.points, sea, ...foam, spray, glow);
  const { show, hit } = RANKS['倍満']!;
  /** 波の高さ */
  const swell = (x: number, z: number, t: number) => {
    const q = both(span(t, 0.1, hit));
    const long = Math.exp(-(((z + 3.2) / 5.2) ** 2));
    const big = span(t, 0.1, 0.9) * (1 - span(t, hit, hit + 0.45));
    let y = 0.95 + 0.34 * Math.sin(x * 0.75 - t * 1.5) + 0.22 * Math.sin(z * 1.1 + x * 0.3 + t * 1.2);
    for (const side of [-1, 1]) { const d = (x - side * mix(14, 1.5, q)) * side; y += big * long * 6 * (d < 0 ? Math.exp(-((d / 1.25) ** 2)) : Math.exp(-((d / 3.1) ** 2))); }
    const rise = out(span(t, hit - 0.05, hit + 0.3)) * (1 - both(span(t, hit + 0.45, hit + 1.5)));
    y += rise * long * 6.4 * Math.exp(-((x / 2) ** 2));
    // ぶつかったあと、低い波が外へ戻る
    const go = (t - hit - 0.4) * 5;
    if (go > 0) for (const side of [-1, 1]) y += long * 2 * Math.exp(-(((x - side * go) / 1.8) ** 2)) * Math.max(0, 1 - go / 14);
    return y;
  };
  return { props, still: 0.15, draw(cast) {
    const { t, tiles, tall, still } = cast;
    const { here, crew, end, after } = open(cast, { hit, away: show, hero: v(0, 3.9, 4.2), aim: v(0, 4.9, 0), way: [-0.35, 0], down: [0.32, 0.19], far: [30, 24], dark: 0.36 });
    const up = both(span(t, 0, 0.6)) * here;
    for (let i = 0; i < form.count; i++) form.setY(i, swell(form.getX(i), form.getZ(i), t) * up - (1 - up) * 1.2);
    form.needsUpdate = true;
    sea.visible = up > 0.02;
    for (const [k, side] of [-1, 1].entries()) {
      const x = side * mix(14, 1.5, both(span(t, 0.1, hit)));
      foam[k]!.position.set(x, swell(x, -3.2, t) + 0.2, -3.2); dye(foam[k]!, 0xeafaff);
      set(foam[k]!, { time: t, force: span(t, 0.3, 0.8) * (1 - span(t, hit, hit + 0.3)) * 1.4 * here, tall });
    }
    spray.position.set(0, 0, -3.2); dye(spray, 0xc8f2ff); set(spray, { time: Math.max(0, t - hit), force: t > hit ? 1.5 * here : 0, tall });
    // 牌は、波に乗って上下する
    for (const [n, i] of crew.entries()) {
      const at = v((n % 15 - 7) * 1.55 + (dice(i) - 0.5), 0, -7.5 + Math.floor(n / 15) * 1.25 + (dice(i + 5) - 0.5));
      const y = swell(at.x, at.z, t);
      const slope = (swell(at.x + 0.4, at.z, t) - swell(at.x - 0.4, at.z, t)) / 0.8;
      const fly = still ? 0 : span(t, hit, hit + 1.3 + dice(i + 3) * 0.5);
      // 真ん中に近い牌は、ぶつかったときに、跳ね上がる
      const toss = Math.sin(fly * Math.PI) * Math.max(0, 1 - Math.abs(at.x) / 7) * (4 + dice(i + 8) * 5);
      const on = (still ? 1 : both(span(t, 0.05, 0.7))) * here;
      tiles[i]!.at.lerp(at.setY(y + 0.45 + toss), on);
      tiles[i]!.turn.slerp(bend(-Math.PI / 2, 0, 0).premultiply(around(AHEAD, Math.atan(slope) * 0.8)).multiply(bend(fly * TURN * (toss > 0 ? 1 : 0), 0, dice(i) * 0.6)), on);
    }
    back(glow, cast, v(0, 6, -12), 32, 0x3a8cff, (0.25 + 0.3 * after) * span(t, 0, 0.8) * here);
    sky.draw(cast, hit + 0.5, here);
    lamp(cast, 0, v(0, 10, 7), 0xffffff, 210 * here);
    lamp(cast, 1, v(0, 6, -1), 0x6ac4ff, (130 + 260 * after) * here);
    end();
  } };
}

/** 三倍満: 日が月に隠れて、黒い太陽のまわりに光が噴き出す。卓の牌が全部つながって、1 頭の長い竜になり、そのまわりを泳ぐ */
function eclipse(): Act {
  const props = new Group();
  const sky = new Sky(5);
  const sun = new Mesh(new SphereGeometry(4.3, 56, 40), light('float d = abs(dot(side, see)); gl_FragColor = vec4(mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.9, 0.6), d), force * 0.8);'));
  const dark = light('float d = abs(dot(side, see)); gl_FragColor = vec4(vec3(0.015, 0.012, 0.03) + vec3(1.0, 0.45, 0.15) * pow(1.0 - d, 5.0) * 0.8, 1.0);');
  dark.blending = NormalBlending; dark.transparent = false; dark.depthWrite = true;
  const moon = new Mesh(new SphereGeometry(4.42, 56, 40), dark);
  const corona = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = (at - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x); float n = noise(vec2(a * 3.0 + 10.0, r * 3.0 - time * 0.35)) * 0.7 + noise(vec2(a * 9.0 + 30.0, r * 5.0 - time * 0.5)) * 0.5; float ray = pow(max(0.0, 1.0 - r), 2.2) * (0.55 + n); gl_FragColor = vec4(mix(vec3(1.0, 0.32, 0.08), vec3(1.0, 0.92, 0.75), pow(max(0.0, 1.0 - r), 1.5)), force * ray * smoothstep(0.24, 0.3, r) * 2.2);'));
  const jewel = halo();
  const eyes = [halo(), halo()];
  const horns = crowd(new ConeGeometry(0.24, 2.4, 10).translate(0, 1.2, 0), solid(0xffc24a, 0.4, 0.3), 2);
  const embers = sparks(520, 'float q = fract(seed.x + time * (0.1 + seed.y * 0.1)); float a = seed.z * 6.2832 + q * 2.0; float r = 4.0 + seed.w * 9.0; p = vec3(cos(a) * r, q * 14.0, sin(a) * r * 0.7 - 3.0); glow = sin(q * 3.1416);', 0.26);
  const ring = wave();
  props.add(sky.points, sun, moon, corona, jewel, ...eyes, horns.mesh, embers, ring);
  const { show, hit } = RANKS['三倍満']!;
  return { props, still: 0.25, draw(cast) {
    const { t, tiles, tall, still, eye } = cast;
    const { here, crew, sink, end, after } = open(cast, { hit, away: show, hero: v(0, 3.7, 4), aim: v(0, 5.3, 0), way: [0.3, 0], down: [0.1, 0.13], far: [30, 24], dark: mix(0.62, 0.2, both(span(t, 0.6, hit))) });
    const size = mix(1, narrow(cast), 0.6);
    const center = v(0, 7.8, -9);
    const cover = both(span(t, 0, hit));
    const up = out(span(t, 0, 0.8)) * here;
    sun.position.copy(center); sun.scale.setScalar(size * up + 0.001); set(sun, { force: here });
    moon.position.copy(center).add(v(mix(11, 0, cover) * size, mix(4, 0, cover) * size, 2.4)); moon.scale.setScalar(size * 0.92 * here + 0.001); moon.visible = here > 0.02;
    corona.position.copy(center).add(v(0, 0, 0.5)); corona.quaternion.copy(eye.quaternion); corona.scale.setScalar(33 * size); set(corona, { time: t, force: out(span(t, hit - 0.15, hit + 0.5)) * here });
    const spark = span(t, hit - 0.5, hit) * (1 - span(t, hit + 0.1, hit + 1.2));
    back(jewel, cast, center.clone().add(v(3.1 * size, 3 * size, 3)), 2 + 9 * spark, 0xfff0d0, spark * 1.2 * here);
    // 竜。頭が太陽の下から出て、うねりながら、外を回る
    sink();
    const body = Math.max(1, crew.length);
    const path = (u: number) => {
      const a = -Math.PI / 2 + u;
      const r = (6.6 + Math.sin(u * 3) * 0.55) * size;
      return v(Math.cos(a) * r * 1.12, center.y - 1 + Math.sin(a) * r * 0.86, center.z + 3.4 + Math.sin(u * 2) * 1.6);
    };
    const swim = (t - hit + 0.9) * 1.05;
    for (const [n, i] of crew.entries()) {
      const u = swim * 1.15 - (n / body) * 5;
      const on = (still ? 1 : both(span(u + (n / body) * 1.2, 0, 0.7))) * here;
      const at = u < 0 && !still ? path(0).setY(-3) : path(u);
      const ahead = path(u + 0.02).sub(path(u)).normalize();
      const across = new Vector3().crossVectors(ahead, v(0, 0, 1)).normalize();
      const out3 = new Vector3().crossVectors(across, ahead).normalize();
      const turn = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, ahead, out3));
      // 2 枚ずつ並べて、頭と胸を太く、尾を細くする
      const thick = n < 8 ? 1.5 : mix(1.35, 0.7, n / body);
      at.addScaledVector(across, (n % 2 ? 0.46 : -0.46) * thick);
      tiles[i]!.at.lerp(at, on); tiles[i]!.turn.slerp(turn, on); tiles[i]!.size = mix(tiles[i]!.size, thick, on);
    }
    for (const [k, one] of eyes.entries()) back(one, cast, path(swim * 1.15 + 0.01).add(v(k ? 0.6 : -0.6, 0.2, 1.1)), 2.4, 0xff3a1a, span(t, hit - 0.2, hit + 0.3) * here);
    const neck = swim * 1.15 - 0.14;
    const ahead = path(neck + 0.02).sub(path(neck)).normalize();
    for (let k = 0; k < 2; k++) horns.place(k, path(neck).add(v(-ahead.y, ahead.x, 0).multiplyScalar(k ? 0.75 : -0.75)).add(v(0, 0, 0.7)), new Quaternion().setFromUnitVectors(UP, ahead.clone().multiplyScalar(-1).add(v(-ahead.y, ahead.x, 0).multiplyScalar(k ? 0.7 : -0.7)).add(v(0, 0, 0.5)).normalize()), (neck > 0 ? 1 : 0.0001) * here);
    horns.done();
    dye(embers, 0xff9a4a); set(embers, { time: t, force: after, tall });
    burst(ring, t, hit, 0xff8a3a, here);
    sky.draw(cast, hit + 0.9, here);
    lamp(cast, 0, v(0, 9, 9), 0xffe6cc, (150 + 60 * after) * here);
    lamp(cast, 1, v(0, 7.5, -2), 0xff6a24, (90 + 420 * after) * here);
    end();
  } };
}

/** 役満: 卓の牌が全部、金の翼になる。あがり牌の後ろで大きく開き、金の雨が降って、二重の花火が上がる */
function phoenix(): Act {
  const props = new Group();
  const sky = new Sky(6);
  const pillars = Array.from({ length: 6 }, () => new Mesh(new CylinderGeometry(0.45, 1.1, 20, 24, 1, true).translate(0, 10, 0), light('float d = abs(dot(side, see)); float n = noise(vec2(at.x * 8.0, at.y * 5.0 - time * 2.0)); gl_FragColor = vec4(mix(vec3(1.0, 0.6, 0.12), vec3(1.0, 0.95, 0.7), d * n), force * d * (1.0 - at.y) * (0.6 + n * 0.6));')));
  const rays = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float a = atan(p.y, p.x); float d = length(p) * 2.0; gl_FragColor = vec4(1.0, 0.78, 0.36, force * smoothstep(0.1, 1.0, sin(a * 18.0 + time * 0.25)) * smoothstep(0.1, 0.25, d) * pow(max(0.0, 1.0 - d), 1.3));'));
  const rain = sparks(900, 'float q = fract(seed.x + time * (0.16 + seed.y * 0.12)); p = vec3((seed.z - 0.5) * 26.0 + sin(time * 0.7 + seed.w * 9.0) * 0.6, 15.0 - q * 15.0, (seed.w - 0.7) * 15.0); glow = sin(q * 3.1416) * (0.55 + 0.45 * sin(seed.y * 40.0 + time * 1.5));', 0.3);
  const glow = halo();
  const rings = [wave(), wave(), wave()];
  const plinth = new Mesh(new BoxGeometry(3.4, 0.5, 2.2).translate(0, 0.25, 0), solid(0xd9a441, 0.25, 0.3));
  props.add(sky.points, ...pillars, rays, rain, glow, ...rings, plinth);
  const { show, hit } = RANKS['役満']!;
  const ROWS = [2.6, 4, 5.4, 6.8] as const;
  return { props, still: 0.25, draw(cast) {
    const { t, tiles, tall, still, eye } = cast;
    const center = v(0, 4.9, 1.5);
    const { here, crew, end, after } = open(cast, { hit, away: show, hero: center, size: 2.6, aim: v(0, 5.3, 0), way: [-0.3, 0], down: [0.36, 0.15], far: [31, 24], dark: 0.3 });
    const size = narrow(cast);
    const spread = still ? 1 : both(span(t, 0.9, hit + 0.15));
    for (const side of [-1, 1]) {
      const wing = crew.filter((_, n) => (n % 2 ? 1 : -1) === side);
      let [row, col] = [0, 0];
      for (const [n, i] of wing.entries()) {
        // 外の段ほど長いので、その分だけ多く並べる
        const far = ROWS[row]! * size;
        const many = row > 2 ? wing.length - n + col : Math.round((wing.length * ROWS[row]!) / 18.8);
        const q = many > 1 ? col / (many - 1) : 0.5;
        // 閉じた翼は下を向いていて、上へ大きく開く
        const a = mix(-1.35, mix(-0.75, 1.15, q), spread);
        const at = v(side * (0.7 * size + Math.cos(a) * far), Math.sin(a) * far + (q - 0.5) * 0.4, -1 - row * 0.5 - Math.cos(a) * 1.1).applyQuaternion(eye.quaternion).add(center);
        const turn = eye.quaternion.clone().multiply(around(AHEAD, side * (a - Math.PI / 2))).multiply(around(UP, Math.PI + side * 0.35));
        const on = (still ? 1 : both(span(t, 0.1 + dice(i) * 0.5, 0.9 + dice(i) * 0.5))) * here;
        tiles[i]!.at.lerp(at, on).add(v(0, Math.sin(on * Math.PI) * 2 * (1 - spread), 0)); tiles[i]!.turn.slerp(turn, on); tiles[i]!.size = mix(tiles[i]!.size, 1.1 * mix(1, size, 0.5), on);
        if (++col >= many) { row++; col = 0; }
      }
    }
    for (const [i, one] of pillars.entries()) { const a = (i / 6) * TURN + 0.5; const p = out(span(t, hit + i * 0.06, hit + 0.4 + i * 0.06)) * here; one.position.set(Math.cos(a) * 9.5 * size, 0, Math.sin(a) * 5 - 5); one.scale.set(p + 0.001, p + 0.001, p + 0.001); set(one, { time: t + i, force: p * 0.8 }); }
    plinth.position.set(0, 0, 1.5); plinth.scale.setScalar(out(span(t, 0.2, 0.9)) * here + 0.001);
    rays.position.copy(center).add(v(0, 0, -7)); rays.quaternion.copy(eye.quaternion); rays.scale.setScalar(44); set(rays, { time: t, force: after * 0.55 });
    back(glow, cast, center.clone().add(v(0, 0, -6)), 24, 0xffb43a, (0.25 * span(t, 0.2, 1.5) + 0.5 * after) * here);
    for (const [i, one] of rings.entries()) burst(one, t, hit + i * 0.22, [0xffe08a, 0xff8a3a, 0xffffff][i]!, here, 0.12 + i * 0.02);
    dye(rain, 0xffcf5a); set(rain, { time: t, force: after * 1.2, tall });
    sky.draw(cast, hit + 0.3, here * 1.1);
    lamp(cast, 0, v(0, 10, 9), 0xfff2d6, (160 + 90 * after) * here);
    lamp(cast, 1, v(0, 3, -1), 0xffa830, (80 + 420 * after) * here);
    end();
  } };
}

export const ranks = () => ({ 花火: fireworks(), 満貫: cherry(), 跳満: carp(), 倍満: billow(), 三倍満: eclipse(), 役満: phoenix() });
