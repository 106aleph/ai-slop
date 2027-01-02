// 役満の演出。役ごとに 1 つずつあって、どれも 3D の卓の中で動く。音と長さは yakuman.ts にある。
// 光、カメラの寄り方、始まりと終わりの間合いは、ほかの演出とそろえる。違うのは中身だけ。カメラは 1 回寄ったら止まる。
import {
  BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, NormalBlending, PlaneGeometry, type ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { AHEAD, around, bend, both, clamp, crowd, dice, dye, facing, halo, light, mix, out, set, span, sparks, TURN, UP, wave, type Act } from './props.ts';
import { back, burst, lamp, open, solid, v } from './stage.ts';
import { DROPS, HOPS, KNOCKS, LEGENDS, TURNS } from './yakuman.ts';
import { kindOf } from './tiles.ts';

/** 手の中の、同じ種類の組。多い順 */
function groupsOf(others: readonly number[]) {
  const all = new Map<number, number[]>();
  for (const one of others) all.set(kindOf(one), [...all.get(kindOf(one)) ?? [], one]);
  return [...all.values()].sort((a, b) => b.length - a.length);
}
/** 牌を、あがり牌の上に、虹のような弧で並べる */
const arch = (i: number, n: number, center: Vector3, r: number, wide = 1.15) => { const a = Math.PI / 2 - ((i - (n - 1) / 2) / Math.max(1, n - 1)) * 2 * wide; return v(center.x + Math.cos(a) * r, center.y + Math.sin(a) * r, center.z); };
/** 国士無双: 十三枚が 1 枚ずつ飛んできて、あがり牌のまわりに円を作る。斬る光が走って、赤い花が散る */
function kokushi(): Act {
  const props = new Group();
  const glow = halo();
  const ring = wave();
  const blade = new Mesh(new PlaneGeometry(1, 1), light('float d = abs(at.y - 0.5) * 2.0; float e = at.x * (1.0 - at.x) * 4.0; gl_FragColor = vec4(mix(vec3(1.0, 0.3, 0.2), vec3(1.0), pow(1.0 - d, 3.0)), pow(1.0 - d, 2.0) * e * force);'));
  const petals = sparks(520, 'float q = fract(seed.x + time * (0.12 + seed.y * 0.1)); p = vec3((seed.z - 0.5) * 20.0 + sin(time + seed.w * 9.0), 13.0 - q * 13.0, (seed.y - 0.7) * 14.0); glow = sin(q * 3.1416);', 0.3);
  props.add(glow, ring, blade, petals);
  const { life, hit, still } = LEGENDS['国士無双']!;
  return { props, still: still / life, draw(cast) {
    const { t, eye, tall } = cast;
    const center = v(0, 5.4, 0);
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: center, size: 2.5, aim: v(0, 5, 0), way: [-0.5, 0], down: [0.42, 0.2], far: [27, 21], dark: 0.3 });
    sink();
    const r = 3.9 + out(span(t, hit - 0.45, hit + 0.3)) * 0.5;
    for (const [i, one] of others.entries()) {
      const a = Math.PI / 2 - (i / others.length) * TURN - t * 0.09;
      const at = v(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(eye.quaternion).add(center);
      put(one, at, 1.15, both(span(t, 0.45 + i * 0.27, 1 + i * 0.27)), eye.quaternion.clone().multiply(around(AHEAD, a - Math.PI / 2)), 3);
    }
    const cut = span(t, 5.45, 5.62);
    blade.position.copy(center).add(v(0, 0, 2).applyQuaternion(eye.quaternion));
    blade.quaternion.copy(eye.quaternion).multiply(around(AHEAD, 0.55));
    blade.scale.set(1 + 25 * out(cut), 0.5 * (1 - span(t, 5.6, 6.3)) + 0.001, 1);
    set(blade, { force: cut > 0 ? (1 - span(t, 5.7, 6.3)) * here * 1.4 : 0 });
    back(glow, cast, v(0, 5.5, -7), 24, 0xff2a1c, (0.25 * span(t, 0.5, 4.5) + 0.45 * after) * here);
    burst(ring, t, hit, 0xff5a3a, here);
    dye(petals, 0xff6a80); set(petals, { time: t, force: after, tall });
    lamp(cast, 0, v(0, 8, 7), 0xffe2c8, 120 * here);
    lamp(cast, 1, v(0, 2, -4), 0xff2a1c, (60 + 320 * after) * here);
    end();
  } };
}

/** 四暗刻: 月の夜。伏せた刻子が、心臓の音のあいだに、1 組ずつ裏返る */
function suanko(): Act {
  const props = new Group();
  const moon = new Mesh(new SphereGeometry(4.6, 48, 32), light('float d = abs(dot(side, see)); float n = noise(at * vec2(14.0, 9.0)) * 0.5 + noise(at * 34.0) * 0.25; gl_FragColor = vec4(mix(vec3(0.5, 0.3, 0.9), vec3(0.98, 0.94, 1.0), d) * (0.3 + n * 0.5), force * smoothstep(0.0, 0.25, d));'));
  const glow = halo();
  const ring = wave();
  const mist = sparks(360, 'float q = fract(seed.x + time * 0.06); p = vec3((seed.y - 0.5) * 26.0, seed.z * 11.0 + sin(time * 0.6 + seed.w * 20.0) * 0.5, (q - 0.8) * 16.0); glow = sin(q * 3.1416);', 0.18);
  props.add(moon, glow, ring, mist);
  const { life, hit, still } = LEGENDS['四暗刻']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, eye } = cast;
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: v(0, 4.9, 1.5), size: 2, aim: v(0, 5.2, 0), way: [0.35, 0], down: [0.14, 0.16], far: [25, 21], dark: 0.16 });
    sink();
    const spots = [[-2.9, 8], [2.9, 8], [-2.9, 2.2], [2.9, 2.2], [0, 2.1]] as const;
    let shine = 0;
    for (const [g, set3] of groupsOf(others).entries()) {
      const [x, y] = spots[Math.min(g, 4)]!;
      const face = g > 3 ? 1 : both(span(t, TURNS[g]! - 0.12, TURNS[g]! + 0.3));
      shine = Math.max(shine, g > 3 ? 0 : face * (1 - span(t, TURNS[g]! + 0.2, TURNS[g]! + 1)));
      for (const [n, one] of set3.entries()) { const at = v(x + (n - (set3.length - 1) / 2) * 1.22, y, 0); put(one, at, 1.18, both(span(t, 0.2 + g * 0.08, 0.95 + g * 0.08)), facing(eye, at).multiply(around(UP, Math.PI * (1 - face))), 1); }
    }
    moon.position.set(0, mix(4, 9.4, both(span(t, 0, hit))), -17);
    set(moon, { time: t, force: 0.9 * span(t, 0.2, 1.4) * here });
    back(glow, cast, moon.position.clone().add(v(0, 0, -2)), 26, 0x7a3cff, (0.4 + 0.5 * after) * span(t, 0.2, 1.4) * here);
    burst(ring, t, hit, 0xb060ff, here);
    dye(mist, 0xb894ff); set(mist, { time: t, force: 0.5 * here * span(t, 0.3, 1.5) + after * 0.5, tall });
    lamp(cast, 0, v(0, 9, 8), 0xdccbff, (70 + 70 * shine + 50 * after) * here);
    lamp(cast, 1, v(0, 3, -6), 0x7a2bff, (140 + 260 * after) * here);
    end();
  } };
}

/** 大三元: 卓の牌が連なって、白、緑、赤の 3 頭の竜になって昇る。最後に、三元牌が 3 組並ぶ */
function daisangen(): Act {
  const props = new Group();
  const COLORS = [0xe8f0ff, 0x2fff8a, 0xff4030] as const;
  const eyes = COLORS.map(() => halo());
  const trails = COLORS.map((_, s) => sparks(170, `float u = clamp((time - ${(0.3 + s * 1.3).toFixed(1)}) * 0.36 - seed.x * 0.5, 0.0, 1.0); float a = ${((s / 3) * TURN).toFixed(3)} + u * 7.5; float r = mix(8.5, 4.4, u); p = vec3(cos(a) * r, u * 9.5 + 0.4, sin(a) * r - 2.0) + (vec3(seed.y, seed.z, seed.w) - 0.5) * 1.5; glow = (1.0 - seed.x) * step(0.001, u) * (1.0 - step(0.999, u));`, 0.3));
  const ring = wave();
  props.add(...eyes, ...trails, ring);
  const { life, hit, still } = LEGENDS['大三元']!;
  const path = (s: number, u: number) => { const a = (s / 3) * TURN + u * 7.5; const r = mix(8.5, 4.4, u); return v(Math.cos(a) * r, u * 9.5 + 0.4, Math.sin(a) * r - 2); };
  return { props, still: still / life, draw(cast) {
    const { t, tiles, tall, still } = cast;
    const { here, others, crew, put, end, after } = open(cast, { hit, hero: v(0, 4.3, 2), aim: v(0, 5, 0), way: [-0.35, 0], down: [0.4, 0.2], far: [30, 22], dark: 0.3 });
    const head = (s: number) => clamp((t - 0.3 - s * 1.3) * 0.36);
    const coil = both(span(t, 4.7, 6.1));
    for (const [k, i] of crew.entries()) {
      const s = k % 3;
      const n = Math.floor(k / 3);
      // 竜の体。頭から順に、卓から持ち上がって、通り道をたどり、最後は、後ろで 3 重の輪になる
      const u = (t - 0.3 - s * 1.3) * 0.36 - n * 0.013;
      const on = still ? 0 : Math.max(both(span(u, 0, 0.1)), coil) * here;
      const [at, next] = [path(s, clamp(u)), path(s, clamp(u) + 0.01)];
      const a = (n / Math.ceil(crew.length / 3)) * TURN + Math.max(0, t - 4.7) * (s % 2 ? -0.16 : 0.16);
      const r = 5.6 + s * 1.5;
      const turn = around(UP, Math.atan2(next.x - at.x, next.z - at.z)).multiply(bend(-Math.PI / 2, 0, 0)).slerp(around(AHEAD, a - Math.PI / 2), coil);
      tiles[i]!.at.lerp(at.lerp(v(Math.cos(a) * r, 5 + Math.sin(a) * r, -4 - s), coil), on);
      tiles[i]!.turn.slerp(turn, on);
    }
    for (const [s, color] of COLORS.entries()) {
      const u = head(s);
      const on = span(u, 0, 0.1) * (1 - span(t, 5.2, 5.8)) * here;
      // 組がそろったら、竜の色で、後ろから照らす
      if (after > 0) back(eyes[s]!, cast, v((s - 1) * 3.35, 8, -1.2), 6.5, color, after * 0.6); else back(eyes[s]!, cast, path(s, u), 5, color, on * 0.8);
      dye(trails[s]!, color); set(trails[s]!, { time: t, force: on, tall });
    }
    const dragons = others.filter((one) => kindOf(one) > 30);
    const plain = others.filter((one) => kindOf(one) <= 30);
    for (const one of dragons) {
      const s = kindOf(one) - 31;
      const mates = dragons.filter((mate) => kindOf(mate) === kindOf(one));
      const at = v((s - 1) * 3.35 + (mates.indexOf(one) - (mates.length - 1) / 2) * 1.05, 8, 0);
      put(one, at, 1.02, both(span(t, 4.95 + s * 0.16, 5.35 + s * 0.16)), undefined, 2);
    }
    for (const [i, one] of plain.entries()) put(one, v((i - (plain.length - 1) / 2) * 1.1, 0.8, 2), 1, both(span(t, 0.1, 0.9)));
    burst(ring, t, hit, 0xffd24a, here);
    lamp(cast, 0, v(0, 9, 7), 0xffffff, (90 + 60 * after) * here);
    const s = Math.min(2, Math.max(0, Math.floor((t - 0.3) / 1.3)));
    lamp(cast, 1, path(s, head(s)).add(v(0, 1, 2)), after > 0 ? 0xffc040 : COLORS[s]!, (after > 0 ? 300 * after : 220 * span(t, 0.3, 0.8) * (1 - span(t, 5.2, hit))) * here);
    end();
  } };
}

/** 大四喜: 東西南北から風が吹き込んで、卓の牌が嵐になる。目に入ると、ぴたりと止まる */
function daisushi(): Act {
  const props = new Group();
  const rain = sparks(700, 'float r = 4.0 + seed.y * 9.0; float s = min(time, 5.7 + (1.0 - exp(-(time - 5.7) * 2.0)) * 0.3 * step(5.7, time)); float a = seed.x * 6.2832 - s * (3.4 - seed.y * 1.8); p = vec3(cos(a) * r, seed.z * 11.0, sin(a) * r); glow = 0.8;', 0.17);
  const column = new Mesh(new CylinderGeometry(2.6, 3.6, 18, 40, 1, true).translate(0, 9, 0), light('float d = abs(dot(side, see)); gl_FragColor = vec4(mix(vec3(0.3, 0.8, 1.0), vec3(1.0), d * 0.6), force * d * d * (1.0 - at.y * 0.6) * 0.55);'));
  const ring = wave();
  props.add(rain, column, ring);
  const { life, hit, still } = LEGENDS['大四喜']!;
  return { props, still: still / life, draw(cast) {
    const { t, tiles, tall, still } = cast;
    const center = v(0, 5.2, 1);
    const { here, others, crew, put, end, after } = open(cast, { hit: 5.7, hero: center, aim: v(0, 5, 0), way: [0.4, 0], down: [0.5, 0.22], far: [31, 22], dark: 0.26 });
    const calm = both(span(t, 5.4, 6));
    // 回った角度。目に入るところで、なめらかに止まる
    const turned = t < 5.4 ? t : 5.4 + (1 - Math.exp(-(t - 5.4) * 3)) / 3;
    for (const i of crew) {
      const r = 7.4 + dice(i) * 4.6;
      const a = dice(i + 200) * TURN - turned * (2.1 - dice(i) * 1);
      const on = still ? 0 : both(span(t, 0.3 + dice(i + 40) * 2.6, 1.5 + dice(i + 40) * 2.6)) * here;
      tiles[i]!.at.lerp(v(Math.cos(a) * r, 0.6 + dice(i + 90) * 9 * (0.56 - 0.44 * Math.sin(a)), Math.sin(a) * r * 0.8 - 2), on);
      tiles[i]!.turn.slerp(bend(dice(i) * 6 + turned * 1.6, a, dice(i + 7) * 6), on);
    }
    const sides = [[3.95, 0], [0, -3.35], [-3.95, 0], [0, 3.7]] as const;
    const winds = others.filter((one) => kindOf(one) > 26 && kindOf(one) < 31);
    for (const one of winds) {
      const w = kindOf(one) - 27;
      const mates = winds.filter((mate) => kindOf(mate) === kindOf(one));
      const n = mates.indexOf(one) - (mates.length - 1) / 2;
      put(one, center.clone().add(v(sides[w]![0] + n * 1.02, sides[w]![1], -0.6)), 1, both(span(t, 0.35 + w * 0.95, 0.95 + w * 0.95)), undefined, 2);
    }
    const plain = others.filter((one) => !winds.includes(one));
    for (const [i, one] of plain.entries()) put(one, v((i - (plain.length - 1) / 2) * 1.1, 0.75, 3), 0.9, both(span(t, 0.1, 0.9)));
    dye(rain, 0x9be4ff); set(rain, { time: t, force: span(t, 0.1, 1) * here * (0.9 - calm * 0.4), tall });
    column.position.set(0, 0, 0); set(column, { force: calm * here });
    burst(ring, t, hit, 0x6fe0ff, here);
    lamp(cast, 0, v(0, 10, 7), 0xe2f6ff, (100 + 60 * after) * here);
    lamp(cast, 1, v(0, 2, -3), 0x2aa8ff, (120 + 300 * calm) * here);
    end();
  } };
}

/** 小四喜: 3 つの大きな風車と、1 つの小さな風車。小さいのが回ると、風が抜けて、花びらが舞う */
function shosushi(): Act {
  const props = new Group();
  const blade = new ConeGeometry(0.62, 1, 3, 1).rotateZ(-Math.PI / 2).translate(0.5, 0.26, 0).scale(1, 1, 0.16);
  const SPOTS = [[-3.7, 6.3, -2, 2], [0, 8.2, -3, 2], [3.7, 6.3, -2, 2], [3.3, 3.2, 1, 1.05]] as const;
  const PAINT = [0xff5a9a, 0xffc02e, 0x3b8cff, 0xfff4f8] as const;
  const wheels = PAINT.map((color) => crowd(blade, solid(color, 0.18, 0.45), 4));
  const poles = crowd(new CylinderGeometry(0.1, 0.1, 1, 10).translate(0, -0.5, 0), solid(0x6a4022, 0, 0.7), 4);
  const caps = crowd(new SphereGeometry(0.2, 16, 12), solid(0xffe08a, 0.3, 0.3), 4);
  const petals = sparks(480, 'float q = fract(seed.x + time * (0.2 + seed.y * 0.14)); p = vec3(-14.0 + q * 28.0, 1.0 + seed.z * 11.0 + sin(q * 9.0 + seed.w * 6.0) * 0.8, (seed.y - 0.6) * 12.0); glow = sin(q * 3.1416);', 0.32);
  const glow = halo();
  const ring = wave();
  props.add(...wheels.map(({ mesh }) => mesh), poles.mesh, caps.mesh, petals, glow, ring);
  const { life, hit, still } = LEGENDS['小四喜']!;
  const STARTS = [0.4, 1.3, 2.2, 3.6];
  return { props, still: still / life, draw(cast) {
    const { t, tall, eye } = cast;
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: v(-0.6, 4.2, 2), size: 2, aim: v(0, 4.9, 0), way: [-0.4, 0], down: [0.3, 0.16], far: [27, 22], dark: 0.5 });
    sink();
    for (const [i, [x, y, z, r]] of SPOTS.entries()) {
      const grow = out(span(t, STARTS[i]! - 0.3, STARTS[i]! + 0.3)) * here;
      const at = v(x, y * (0.3 + 0.7 * grow), z);
      const spin = Math.max(0, t - STARTS[i]!) * 1.1 + Math.max(0, t - 4.5) ** 1.4 * 1.3;
      const face = facing(eye, at);
      for (let n = 0; n < 4; n++) wheels[i]!.place(n, at, face.clone().multiply(around(AHEAD, (n / 4) * TURN - spin)), r * grow);
      wheels[i]!.done();
      poles.place(i, at, bend(0, 0, 0), v(grow, at.y, grow));
      caps.place(i, at.clone().add(v(0, 0, 0.3)), face, grow * r * 0.6);
    }
    poles.done(); caps.done();
    for (const [i, one] of others.entries()) put(one, v((i - (others.length - 1) / 2) * 0.76, 0.7, 3.4), 0.74, both(span(t, 0.1 + i * 0.03, 0.8 + i * 0.03)));
    back(glow, cast, v(0, 4, -12), 34, 0xff7ab8, (0.22 * span(t, 0, 1.5) + 0.3 * after) * here);
    dye(petals, 0xff9ccb); set(petals, { time: t, force: span(t, 4.5, 5.4) * here, tall });
    burst(ring, t, hit, 0xff9ccb, here);
    lamp(cast, 0, v(-3, 8, 8), 0xfff2e2, 170 * here);
    lamp(cast, 1, v(3, 4, 4), 0xff8ac0, (80 + 180 * after) * here);
    end();
  } };
}

/** 字一色: 闇に金の粉が降る。字牌が石碑のように立ち、金の筆が、宙に 3 画を引く */
function tsuiso(): Act {
  const props = new Group();
  const dust = sparks(620, 'float q = fract(seed.x + time * (0.14 + seed.y * 0.1)); p = vec3((seed.z - 0.5) * 24.0, 13.0 - q * 13.0, (seed.w - 0.75) * 16.0); glow = sin(q * 3.1416);', 0.16);
  // 3 画。払うほど細く、かすれる
  const strokes = Array.from({ length: 3 }, () => new Mesh(new PlaneGeometry(1, 1), light('float w = (0.2 + 0.24 * sin(at.x * 2.6 + 0.5)) * smoothstep(0.0, 0.05, at.x) * (1.0 - at.x * 0.45); float d = abs(at.y - 0.5 - sin(at.x * 3.14) * 0.05) + (noise(vec2(at.x * 24.0, at.y * 5.0)) - 0.5) * 0.06; float body = 1.0 - smoothstep(w - 0.03, w, d); float dry = smoothstep(at.x * 0.75 - 0.3, at.x * 0.75, noise(vec2(at.x * 5.0, at.y * 46.0))); float ink = 1.0 - smoothstep(time - 0.04, time, at.x); gl_FragColor = vec4(mix(vec3(1.0, 0.55, 0.1), vec3(1.0, 0.95, 0.7), smoothstep(time - 0.15, time, at.x)), body * dry * ink * force);')));
  const glow = halo();
  const ring = wave();
  props.add(dust, ...strokes, glow, ring);
  const { life, hit, still } = LEGENDS['字一色']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, eye } = cast;
    const center = v(0, 4, 2);
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: center, aim: v(0, 4.9, 0), way: [0.35, 0], down: [0.36, 0.2], far: [26, 21.5], dark: 0.14 });
    sink();
    for (const [i, one] of others.entries()) {
      // 浮かんでから、2 枚ずつ、石碑のように立つ
      const backRow = i < 7;
      const [n, x] = backRow ? [i, (i - 3) * 1.4] : [i - 7, (i - 9.5) * 1.62 + Math.sign(i - 9.5) * 0.9];
      const fall = both(span(t, 3.3 + n * 0.14, 3.5 + n * 0.14));
      const at = v(x, mix(backRow ? 9.2 : 6.4, backRow ? 7.3 : 1.3, fall), backRow ? -1.5 : 2.4);
      put(one, at, backRow ? 1.28 : 1.15, both(span(t, 0.2 + i * 0.15, 0.9 + i * 0.15)), undefined, 1.5);
    }
    for (const [i, one] of strokes.entries()) {
      const run = both(span(t, 5.4 + i * 0.38, 5.75 + i * 0.38));
      const [x, y, lean, long] = ([[0, 1, 0.07, 9.4], [-2.1, -0.1, -2.25, 6.4], [2.2, -0.3, -0.8, 6]] as const)[i]!;
      one.position.copy(center).add(v(x, y, -1).applyQuaternion(eye.quaternion));
      one.quaternion.copy(eye.quaternion).multiply(around(AHEAD, lean));
      one.scale.set(long, 2.1, 1);
      set(one, { time: run * 1.06, force: run ? 1.5 * here : 0 });
    }
    back(glow, cast, v(0, 5, -8), 26, 0xd08a20, (0.12 + 0.45 * after) * here);
    dye(dust, 0xffc24a); set(dust, { time: t, force: span(t, 0.1, 1) * here, tall });
    burst(ring, t, hit, 0xffc24a, here);
    lamp(cast, 0, v(0, 9, 8), 0xfff0cc, (105 + 60 * after) * here);
    lamp(cast, 1, v(0, 3, -3), 0xffa020, (70 + 330 * after) * here);
    end();
  } };
}

/** 清老頭: 朱塗りの門を 3 度たたくと、扉が開いて、金の光の中から、一と九が出てくる */
function chinroto(): Act {
  const props = new Group();
  const wood = solid(0xb01c14, 0.1, 0.5);
  const gold = solid(0xffc44a, 0.35, 0.3);
  const gate = new Group();
  const doors = [-1, 1].map((side) => {
    const door = new Group();
    door.position.x = side * 4.1;
    door.add(new Mesh(new BoxGeometry(4.1, 8.4, 0.5).translate(-side * 2.05, 4.2, 0), wood));
    const studs = crowd(new SphereGeometry(0.2, 12, 8), gold, 20);
    for (let i = 0; i < 20; i++) studs.place(i, v(-side * (0.6 + (i % 4) * 0.95), 1 + Math.floor(i / 4) * 1.6, 0.3), bend(0, 0, 0), 1);
    studs.done();
    door.add(studs.mesh);
    gate.add(door);
    return door;
  });
  for (const side of [-1, 1]) gate.add(new Mesh(new CylinderGeometry(0.45, 0.5, 9.6, 20).translate(side * 4.55, 4.8, 0), wood));
  gate.add(new Mesh(new BoxGeometry(11.6, 0.9, 1.2).translate(0, 9.3, 0), wood), new Mesh(new BoxGeometry(12.6, 0.35, 1.6).translate(0, 9.95, 0), gold));
  const glow = halo();
  const rays = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float a = atan(p.y, p.x); float d = length(p) * 2.0; gl_FragColor = vec4(1.0, 0.8, 0.4, force * smoothstep(0.2, 1.0, sin(a * 14.0 + time * 0.3)) * pow(max(0.0, 1.0 - d), 1.4));'));
  const knocks = KNOCKS.map(() => { const ring = wave(); ring.rotation.set(0, 0, 0); return ring; });
  const ring = wave();
  const dust = sparks(300, 'float q = fract(seed.x + time * 0.25); p = vec3((seed.y - 0.5) * 7.0 * (1.0 + q), 0.5 + seed.z * 7.5, -5.0 + q * 11.0); glow = sin(q * 3.1416);', 0.2);
  props.add(gate, glow, rays, ...knocks, ring, dust);
  const { life, hit, still } = LEGENDS['清老頭']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, eye } = cast;
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: v(0, 4.4, 3), aim: v(0, 4.8, 0), way: [-0.3, 0], down: [0.3, 0.15], far: [28, 23], dark: 0.36 });
    sink();
    const rise = both(span(t, 0, 0.7)) * here;
    gate.position.set(0, -10.5 * (1 - rise), -5);
    const wide = both(span(t, 3.9, 5.9));
    for (const [i, door] of doors.entries()) door.rotation.y = (i ? 1 : -1) * wide * -1.75;
    for (const [i, one] of knocks.entries()) { const q = span(t, KNOCKS[i]!, KNOCKS[i]! + 0.8); one.position.set(0, 4.4, -4.6); one.scale.setScalar(0.5 + out(q) * 4.5); dye(one, 0xffd070); set(one, { force: q > 0 && q < 1 ? (1 - q) * here : 0 }); }
    back(glow, cast, v(0, 4.6, -8), 17, 0xffb43a, (wide * 0.85 + after * 0.1) * here);
    rays.position.set(0, 4.6, -7.5); rays.quaternion.copy(eye.quaternion); rays.scale.setScalar(34); set(rays, { time: t, force: wide * 0.5 * here });
    for (const [i, one] of others.entries()) {
      // 門の奥から、2 段に並んで出てくる
      const row = i < 7 ? 0 : 1;
      const at = v((row ? i - 9.5 : i - 3) * 1.2, row ? 1.5 : 7.3, row ? 3.4 : 1.5);
      const far = v(at.x * 0.3, 3.5, -9);
      const p = both(span(t, 4.7 + (i % 7) * 0.07, 5.8 + (i % 7) * 0.07));
      put(one, far.lerp(at, cast.still ? 1 : p), mix(0.01, 1.08, cast.still ? 1 : p), both(span(t, 0.1, 0.9)));
    }
    dye(dust, 0xffd27a); set(dust, { time: t, force: wide * here, tall });
    burst(ring, t, hit, 0xffc84a, here);
    lamp(cast, 0, v(0, 8, 9), 0xfff0d8, 130 * here);
    lamp(cast, 1, v(0, 4, -3), 0xffb43a, wide * 420 * here);
    end();
  } };
}

/** 緑一色: 卓から草がいっせいに伸びて、草原になる。風がわたり、光がさして、緑の牌が起き上がる */
function ryuiso(): Act {
  const props = new Group();
  const COUNT = 620;
  const grass = crowd(new ConeGeometry(0.13, 1, 4, 1).translate(0, 0.5, 0), solid(0x1fae4c, 0.12, 0.7), COUNT);
  const seats = Array.from({ length: COUNT }, (_, i) => { const a = i * 2.39996; const r = Math.sqrt(i / COUNT) * 13; return { x: Math.cos(a) * r, z: Math.sin(a) * r, tall: 1.1 + dice(i) * 1.5, r }; });
  const beams = Array.from({ length: 3 }, () => new Mesh(new CylinderGeometry(0.7, 2.6, 20, 24, 1, true).translate(0, 10, 0), light('float d = abs(dot(side, see)); gl_FragColor = vec4(0.8, 1.0, 0.55, force * d * d * 0.3);')));
  const flies = sparks(260, 'float q = fract(seed.x + time * 0.1); p = vec3((seed.y - 0.5) * 20.0 + sin(time * 0.8 + seed.w * 20.0), 0.8 + seed.z * 9.0 * q, (seed.w - 0.6) * 14.0); glow = sin(q * 3.1416);', 0.26);
  const ring = wave();
  props.add(grass.mesh, ...beams, flies, ring);
  const { life, hit, still } = LEGENDS['緑一色']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, still } = cast;
    const center = v(0, 4.3, 1);
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: center, aim: v(0, 4.9, 0), way: [0.45, 0], down: [0.34, 0.2], far: [27, 21.5], dark: 0.42 });
    sink();
    for (const [i, { x, z, tall: high, r }] of seats.entries()) {
      const grow = out(span(t, 0.4 + r * 0.2, 1.2 + r * 0.2)) * here;
      const wind = still ? 0 : Math.sin(t * 1.7 - x * 0.45 + z * 0.2) * 0.16;
      grass.place(i, v(x, 0, z), bend(wind * 0.5, dice(i + 5) * TURN, wind + (dice(i + 9) - 0.5) * 0.3), v(grow, high * grow + 0.001, grow));
    }
    grass.done();
    for (const [i, one] of others.entries()) put(one, arch(i, others.length, center.clone().setZ(0), 4.5, 1.6), 0.92, both(span(t, 1.6 + i * 0.15, 2.4 + i * 0.15)), undefined, 1.5);
    const sun = span(t, 3.7, 5) * here;
    for (const [i, one] of beams.entries()) { one.position.set((i - 1) * 4.6, 0, -4 - (i % 2) * 2); one.rotation.z = -0.28; set(one, { force: sun * (0.7 + 0.3 * after) }); }
    dye(flies, 0xc8ff8a); set(flies, { time: t, force: span(t, 1, 2.5) * here, tall });
    burst(ring, t, hit, 0x8cff6a, here);
    lamp(cast, 0, v(0, 10, 7), 0xf2ffe0, (110 + 60 * after) * here);
    lamp(cast, 1, v(0, 5, -4), 0x6aff5a, (60 + 260 * sun) * here);
    end();
  } };
}

/** 九蓮宝燈: 夜の水面に、一から九まで灯りがともる。真ん中で、大きな蓮が開く */
function churen(): Act {
  const props = new Group();
  const leaf = new PlaneGeometry(1, 1, 6, 10);
  const form = leaf.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < form.count; i++) { const [x, y] = [form.getX(i), form.getY(i) + 0.5]; const wide = Math.sin(Math.PI * clamp(y * 0.94 + 0.05) ** 0.75) * 0.62; form.setXYZ(i, x * wide * 2, y, (x * 2) ** 2 * 0.16 + y * y * 0.3); }
  leaf.computeVertexNormals();
  const LAYERS = [[9, 5, 0xff8fc4], [8, 4.2, 0xffb4d8], [7, 3.2, 0xffdcec]] as const;
  const petals = LAYERS.map(([count, , color]) => { const skin = solid(color, 0.22, 0.6); skin.side = DoubleSide; return crowd(leaf, skin, count); });
  const water = new Mesh(new PlaneGeometry(30, 30).rotateX(-Math.PI / 2), light('vec2 p = (at - 0.5) * 30.0; float r = length(p); float n = noise(p * 1.4 + time * 0.25) * noise(p * 3.1 - time * 0.2); gl_FragColor = vec4(mix(vec3(0.05, 0.12, 0.4), vec3(0.8, 0.7, 1.0), pow(n, 2.0) * 2.0), force * smoothstep(15.0, 6.0, r) * 0.8);'));
  const lamps = Array.from({ length: 9 }, () => halo());
  const ring = wave();
  const rise = sparks(260, 'float q = fract(seed.x + time * (0.08 + seed.y * 0.08)); float a = seed.z * 6.2832 + q; float r = 1.5 + seed.w * 8.0; p = vec3(cos(a) * r, q * 11.0, sin(a) * r - 1.0); glow = sin(q * 3.1416);', 0.24);
  props.add(...petals.map(({ mesh }) => mesh), water, ...lamps, ring, rise);
  const { life, hit, still } = LEGENDS['九蓮宝燈']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall } = cast;
    const center = v(0, 4.2, 0.5);
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: center, size: 2.1, aim: v(0, 4.5, 0), way: [-0.45, 0], down: [0.5, 0.26], far: [28, 21.5], dark: 0.2 });
    sink();
    water.position.y = 0.06; set(water, { time: t, force: span(t, 0, 1) * here });
    const bloom = both(span(t, 4.7, 6.8));
    for (const [n, [count, size]] of LAYERS.entries()) {
      for (let i = 0; i < count; i++) {
        const a = ((i + n * 0.5) / count) * TURN;
        const lean = mix(0.08, [1.25, 0.85, 0.5][n]!, bloom);
        petals[n]!.place(i, v(Math.sin(a) * 0.5, 0.15, Math.cos(a) * 0.5 - 0.6), around(UP, a).multiply(bend(lean, 0, 0)), size * out(span(t, 0.3, 1.6)) * here * mix(0.55, 1, bloom) + 0.001);
      }
      petals[n]!.done();
    }
    // 一から九が 1 枚ずつ。余った牌は、同じ数の牌の外側に並ぶ
    const seen = new Map<number, number>();
    for (const one of others) {
      const n = kindOf(one) % 9;
      const same = seen.get(n) ?? 0;
      seen.set(n, same + 1);
      const p = both(span(t, 0.6 + n * 0.44, 1.2 + n * 0.44));
      const spot = arch(n, 9, v(0, 3.4, 0), 4.5 + same * 1.5, 1.5);
      put(one, spot, 1.02, p, undefined, 1);
    }
    for (const [n, one] of lamps.entries()) back(one, cast, arch(n, 9, v(0, 3.4, -0.7), 4.5, 1.5), 3.4, 0xffc070, span(t, 0.75 + n * 0.44, 1.1 + n * 0.44) * 0.5 * here);
    dye(rise, 0xffd9a0); set(rise, { time: t, force: (bloom * 0.8 + after * 0.3) * here, tall });
    burst(ring, t, hit, 0xffa0d0, here);
    lamp(cast, 0, v(0, 9, 8), 0xfff0e6, (95 + 55 * after) * here);
    lamp(cast, 1, v(0, 1.6, 1), 0xff8ac8, (20 + 70 * bloom) * here);
    end();
  } };
}

/** 四槓子: 牌の塔が 4 本、空から落ちてくる。落ちるたびに、卓の割れ目が光り、最後に噴火する */
function sukantsu(): Act {
  const props = new Group();
  const cracks = new Mesh(new PlaneGeometry(28, 28).rotateX(-Math.PI / 2), light('vec2 p = (at - 0.5) * 28.0; float n = abs(noise(p * 0.55) - 0.5) + abs(noise(p * 1.3 + 7.0) - 0.5) * 0.4; float line = pow(1.0 - smoothstep(0.0, 0.16, n), 2.0); float r = length(p); gl_FragColor = vec4(mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.8, 0.3), line * line), line * force * smoothstep(13.0, 4.0, r));'));
  const rock = new Mesh(new CylinderGeometry(1.7, 6.2, 5, 14, 3, true).translate(0, 2.5, 0), new MeshStandardMaterial({ color: 0x3a2a26, roughness: 0.95, flatShading: true, side: DoubleSide }));
  const lava = sparks(760, 'float q = fract(seed.x + time * (0.42 + seed.y * 0.2)); float a = seed.z * 6.2832; float r = (0.3 + seed.w * 6.5) * q; p = vec3(cos(a) * r, 5.0 + q * (17.0 + seed.y * 8.0) - q * q * 24.0, sin(a) * r); glow = 1.0 - q * q;', 0.42);
  const glow = halo();
  const ring = wave();
  const hits = DROPS.map(wave);
  props.add(cracks, rock, lava, glow, ring, ...hits);
  const { life, hit, still } = LEGENDS['四槓子']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, eye, still } = cast;
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: v(0, 3.2, 3.4), size: 2.1, aim: v(0, 4.8, 0), way: [0.35, 0], down: [0.3, 0.17], far: [28, 23], dark: 0.24 });
    sink();
    const groups = groupsOf(others);
    for (const [g, four] of groups.entries()) for (const [n, one] of four.entries()) {
      if (g > 3) { put(one, v(1.9 + n * 1.1, 2.6, 3), 1.2, both(span(t, 0.2, 0.9))); continue; }
      const fall = span(t, DROPS[g]! - 0.1 + n * 0.09, DROPS[g]! + 0.2 + n * 0.09) ** 2;
      const spot = v([-4.1, -1.9, 1.9, 4.1][g]! , 0.85 + n * 1.62, g % 3 ? -0.8 : 0);
      // 落ちる前は、画面の上で待つ
      const sky = spot.clone().setY(spot.y + 15);
      put(one, sky.lerp(spot, still ? 1 : fall), 1.18, both(span(t, 0.05, 0.5)), around(UP, Math.atan2(eye.position.x - spot.x, eye.position.z - spot.z) * 0.8));
    }
    const deep = DROPS.filter((at) => t > at + 0.4).length / 4;
    const fire = span(t, 4.9, 5.3) * here;
    cracks.position.y = 0.08; set(cracks, { time: t, force: (deep * 0.8 + fire * 0.5) * here });
    for (const [i, one] of hits.entries()) { const q = span(t, DROPS[i]! + 0.45, DROPS[i]! + 1.2); one.position.set([-4.1, -1.9, 1.9, 4.1][i]!, 0.1 + i * 0.01, 0); one.scale.setScalar(1 + out(q) * 6); dye(one, 0xff8a3a); set(one, { force: q > 0 && q < 1 ? (1 - q) * here : 0 }); }
    rock.position.set(0, -5.4 * (1 - both(span(t, 3.9, 5)) * here), -7);
    lava.position.set(0, 0, -7); dye(lava, 0xff7a1a); set(lava, { time: t, force: fire * 2, tall });
    back(glow, cast, v(0, 5.5, -8), 17, 0xff4a10, fire * 0.75);
    burst(ring, t, hit, 0xff6a1a, here);
    lamp(cast, 0, v(0, 8, 9), 0xffe8d0, (110 + 40 * after) * here);
    lamp(cast, 1, v(0, 5, -4), 0xff4a10, (deep * 110 + fire * 420) * here);
    end();
  } };
}

/** 天和: 雲が割れて、光の柱が降りる。十四枚が、空から舞い降りる */
function tenho(): Act {
  const props = new Group();
  const clouds = Array.from({ length: 12 }, () => halo());
  const beams = Array.from({ length: 5 }, () => new Mesh(new CylinderGeometry(0.5, 2, 22, 24, 1, true).translate(0, 11, 0), light('float d = abs(dot(side, see)); gl_FragColor = vec4(mix(vec3(1.0, 0.85, 0.5), vec3(1.0), d), force * d * d * 0.34);')));
  const feathers = sparks(360, 'float q = fract(seed.x + time * (0.1 + seed.y * 0.07)); p = vec3((seed.z - 0.5) * 18.0 + sin(time * 0.9 + seed.w * 12.0) * 0.8, 14.0 - q * 14.0, (seed.w - 0.7) * 12.0); glow = sin(q * 3.1416);', 0.3);
  const glow = halo();
  const ring = wave();
  props.add(...clouds, ...beams, feathers, glow, ring);
  const { life, hit, still } = LEGENDS['天和']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, still } = cast;
    const center = v(0, 4.2, 1.5);
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: center, aim: v(0, 5, 0), way: [-0.3, 0], down: [0.12, 0.2], far: [28, 21.5], dark: 0.4 });
    sink();
    const part = both(span(t, 1, 3.6));
    for (const [i, one] of clouds.entries()) { const side = i % 2 ? 1 : -1; back(one, cast, v(side * (1 + Math.floor(i / 2) * 1.5 + part * 6.5), 9.6 + dice(i) * 2.4, -6 - dice(i + 3) * 4), 7 + dice(i + 5) * 5, 0x8fb4e8, 0.34 * span(t, 0, 0.9) * here); }
    for (const [i, one] of beams.entries()) { one.position.set((i - 2) * 2.5, 0, -4 - (i % 2) * 2); one.rotation.z = (i - 2) * -0.07; set(one, { force: out(span(t, 1.3 + i * 0.2, 2.8 + i * 0.2)) * here }); }
    for (const [i, one] of others.entries()) {
      const p = out(span(t, 2.2 + i * 0.16, 3.6 + i * 0.16));
      const spot = arch(i, others.length, center.clone().setZ(0), 4.5, 1.6);
      const from = v(spot.x * 0.4, 17, spot.z);
      put(one, from.lerp(spot, still ? 1 : p), 0.92, both(span(t, 0.1, 0.9)));
    }
    back(glow, cast, v(0, 5, -6), 22, 0xffe6a0, (part * 0.3 + after * 0.35) * here);
    dye(feathers, 0xfff2c8); set(feathers, { time: t, force: part * here, tall });
    burst(ring, t, hit, 0xffe6a0, here);
    lamp(cast, 0, v(0, 9, 8), 0xffffff, (100 + 50 * after) * here);
    lamp(cast, 1, v(0, 11, 0), 0xffe2a0, part * 340 * here);
    end();
  } };
}

/** 地和: 星空の中、卓の向こうから地球が昇る。十三枚が、そのまわりを回る */
function chiho(): Act {
  const props = new Group();
  const skin: ShaderMaterial = light('vec2 p = vec2(fract(at.x + time * 0.012) * 12.0, at.y * 6.0); float n = noise(p) * 0.6 + noise(p * 2.3 + 4.0) * 0.3 + noise(p * 5.1) * 0.15; float land = smoothstep(0.52, 0.58, n); float cloud = smoothstep(0.55, 0.8, noise(p * vec2(1.4, 3.0) + 9.0)); float d = max(0.0, dot(side, see)); float sun = clamp(dot(side, normalize(vec3(-0.5, 0.7, 0.6))) * 1.2 + 0.25, 0.06, 1.0); vec3 c = mix(vec3(0.03, 0.22, 0.62), mix(vec3(0.12, 0.5, 0.2), vec3(0.62, 0.52, 0.28), smoothstep(0.62, 0.8, n)), land); c = mix(c, vec3(1.0), cloud * 0.7); gl_FragColor = vec4(c * sun + vec3(0.25, 0.6, 1.0) * pow(1.0 - d, 3.0), 1.0);');
  skin.blending = NormalBlending; skin.transparent = false; skin.depthWrite = true;
  const earth = new Mesh(new SphereGeometry(3.5, 56, 40), skin);
  const glow = halo();
  const stars = sparks(420, 'float a = seed.x * 6.2832; p = vec3((seed.x - 0.5) * 60.0, seed.y * 26.0 - 2.0, -22.0 - seed.z * 8.0); glow = 0.5 + 0.5 * sin(time * 0.8 + a * 7.0);', 0.2);
  const ring = wave();
  props.add(earth, glow, stars, ring);
  const { life, hit, still } = LEGENDS['地和']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall, eye } = cast;
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: v(0, 2.7, 4), size: 2, aim: v(0, 4.1, 0), way: [0.3, 0], down: [0.3, 0.16], far: [28, 22.5], dark: 0.22 });
    sink();
    const up = both(span(t, 0.3, 5.4)) * here;
    const center = v(0, mix(-4.2, 6.2, up), -3);
    earth.position.copy(center); set(earth, { time: t, force: 1 });
    earth.visible = up > 0;
    back(glow, cast, center.clone().add(v(0, 0, -2)), 15, 0x3a9cff, (0.45 * up + 0.25 * after) * here);
    const tilt = around(AHEAD, 0.3).multiply(bend(0.34, 0, 0));
    for (const [i, one] of others.entries()) {
      const a = (i / others.length) * TURN + t * 0.28;
      const at = v(Math.sin(a) * 4.9, 0, Math.cos(a) * 4.9).applyQuaternion(tilt).add(center.clone().setY(6.2));
      put(one, at, 1.02, both(span(t, 3 + i * 0.1, 4 + i * 0.1)), facing(eye, at), 1);
    }
    dye(stars, 0xcfe6ff); set(stars, { time: t, force: span(t, 0.2, 1.4) * here, tall });
    burst(ring, t, hit, 0x6fe3ff, here);
    lamp(cast, 0, v(-4, 9, 8), 0xffffff, (110 + 50 * after) * here);
    lamp(cast, 1, v(0, 6, 1.5), 0x4ab0ff, (up * 90 + after * 160) * here);
    end();
  } };
}

/** 数え役満: 金の階段が 1 段ずつ伸びて、牌が 1 翻ずつ跳び乗る。13 段めで、金の粒が噴き上がる */
function kazoe(): Act {
  const props = new Group();
  const COLORS = [0x3b5bdb, 0x3b5bdb, 0x3b5bdb, 0x3b5bdb, 0x3b5bdb, 0x12b886, 0xf08c00, 0xf08c00, 0xe64980, 0xe64980, 0xe64980, 0x9c5cff, 0xffc63a] as const;
  const steps = COLORS.map((color) => new Mesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), solid(color, 0.25, 0.4)));
  const coins = sparks(640, 'float q = fract(seed.x + time * (0.35 + seed.y * 0.15)); float a = seed.z * 6.2832; float r = (0.5 + seed.w * 5.0) * q; p = vec3(cos(a) * r, q * (11.0 + seed.y * 5.0) - q * q * 15.0, sin(a) * r); glow = 1.0 - q * q;', 0.36);
  const glow = halo();
  const ring = wave();
  props.add(...steps, coins, glow, ring);
  const { life, hit, still } = LEGENDS['数え役満']!;
  return { props, still: still / life, draw(cast) {
    const { t, tall } = cast;
    const { here, others, sink, put, end, after } = open(cast, { hit, hero: v(-2.1, 7.6, 1), aim: v(0, 4.9, 0), way: [-0.4, -0.12], down: [0.34, 0.2], far: [28, 22.5], dark: 0.34 });
    sink();
    const spot = (i: number) => v(-4.8 + i * 0.8, 0.5 + i * 0.47, 2.2 - i * 0.34);
    for (const [i, one] of steps.entries()) { const p = out(span(t, HOPS[i]! - 0.1, HOPS[i]! + 0.2)) * here; const at = spot(i); one.position.set(at.x, 0, at.z); one.scale.set(0.78, at.y * p + 0.001, 1.1); one.visible = p > 0; }
    for (const [i, one] of others.entries()) { const n = Math.min(12, i); put(one, spot(n).add(v(0, 0.66, 0)), 0.9, both(span(t, HOPS[n]! - 0.12, HOPS[n]! + 0.24)), undefined, 2.4); }
    const top = spot(12);
    const on = after;
    coins.position.copy(top).add(v(0, 0.6, -0.8)); dye(coins, 0xffd04a); set(coins, { time: t, force: on * 1.3, tall });
    back(glow, cast, top.clone().add(v(0, 1.4, -2)), 11, 0xffb020, span(t, HOPS[12]!, hit) * 0.7 * here);
    burst(ring, t, hit, 0xffd02e, here);
    lamp(cast, 0, v(-1, 9, 9), 0xfff4dc, 140 * here);
    lamp(cast, 1, top.clone().add(v(0, 2.5, 2)), 0xffb830, (span(t, 4.2, hit) * 110 + after * 200) * here);
    end();
  } };
}

export const legends = () => ({
  国士無双: kokushi(), 四暗刻: suanko(), 大三元: daisangen(), 大四喜: daisushi(), 小四喜: shosushi(), 字一色: tsuiso(), 清老頭: chinroto(),
  緑一色: ryuiso(), 九蓮宝燈: churen(), 四槓子: sukantsu(), 天和: tenho(), 地和: chiho(), 数え役満: kazoe(),
});
