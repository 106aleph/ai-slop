// あがり牌ごとの演出。中だけは theatre.ts にある。
// どれも cue 秒後に、いちばん大きなことが起きる。牌の種類ごとに、起きることも、カメラの動きも違う。
import { ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, Path, PlaneGeometry, type Quaternion, Shape, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { AHEAD, around, bend, both, clamp, clear, crowd, dice, dye, facing, halo, light, look, loose, mix, out, part, rest, set, span, sparks, TURN, UP, wave, type Act, type Cast } from './props.ts';

/** どの演出でも同じところ。牌を at へ運んで、カメラを向けて、部屋を暗くして、終わりに全部戻す。turn がなければ、牌はカメラを向く */
interface Shot { at: Vector3; size?: number; turn?: Quaternion; aim?: Vector3; way: number; down: number; far: number; dark?: number }
function stand(cast: Cast, { at, size = 2.7, turn, aim = at, way, down, far, dark = 0.34 }: Shot) {
  const { t, life, hold, tiles, hero, eye, still, room } = cast;
  const leave = hold ? 0 : both(span(t, life - 0.42, life));
  const near = still ? 1 : out(span(t, 0, 0.34));
  look(cast, aim, way, down, far, both(span(t, 0, 0.45)), leave);
  clear(cast, 1 - leave);
  room(mix(mix(1, dark, both(span(t, 0, 0.3))), 1, leave));
  const won = tiles[hero]!;
  won.held = false;
  won.at.lerp(at, near);
  won.size = mix(won.size, size, near);
  won.turn.slerp(turn ?? facing(eye, won.at), near);
  return { won, here: 1 - leave, leave };
}
/** 最後に、ほかの牌をよけて、あがり牌を元の場所へ帰す */
function end(cast: Cast, here: number) { part(cast, both(span(cast.t, 0, 0.4)) * here); rest(cast, 1 - here); }
const solid = (color: number, glow = 0, rough = 0.5) => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: rough });
const lamp = ({ lights }: Cast, i: number, at: Vector3, color: number, force: number) => { const one = lights[i]!; one.position.copy(at); one.color.set(color); one.intensity = force; };
/** at が、あがり牌の前をふさぐなら 0、離れていれば 1 */
function open({ tiles, hero, eye }: Cast, at: Vector3) {
  const way = tiles[hero]!.at.clone().sub(eye.position);
  const along = at.clone().sub(eye.position).dot(way) / way.lengthSq();
  return along > 1 ? 1 : clamp(at.distanceTo(eye.position.clone().addScaledVector(way, along)) - tiles[hero]!.size * 0.8 * along);
}
/** 縦長の画面では、横に並べるものを、内側へ寄せる */
const narrow = ({ home }: Cast) => clamp(home.aspect / 0.85, 0.5);
/** i 番目を、n 個のうちの、-1 から 1 のどこかに置く */
const spread = (i: number, n: number) => n > 1 ? (i / (n - 1)) * 2 - 1 : 0;

/** 東: 卓の向こうから、大きな日が昇る。朝日を浴びた牌が、手前から順に起き上がる */
function sunrise(): Act {
  const props = new Group();
  const sun = new Mesh(new SphereGeometry(6, 48, 32), light('float d = abs(dot(side, see)); gl_FragColor = vec4(mix(vec3(1.0, 0.25, 0.05), vec3(1.0, 0.85, 0.45), d), force * (0.55 + 0.45 * d));'));
  const glow = halo();
  const rays = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float a = atan(p.y, p.x); float d = length(p) * 2.0; float beam = smoothstep(0.25, 1.0, sin(a * 16.0 + time * 0.5)); gl_FragColor = vec4(color, force * beam * smoothstep(0.18, 0.3, d) * pow(max(0.0, 1.0 - d), 1.3));'));
  props.add(sun, glow, rays);
  return { props, still: 0.75, draw(cast) {
    const { t, life, cue, tiles, eye } = cast;
    const up = out(span(t, cue - 0.3, cue + 0.9));
    const { won, here } = stand(cast, { at: new Vector3(0, 3, 1.5), aim: new Vector3(0, 3.6, -1), way: mix(0.16, -0.1, t / life), down: mix(0.3, 0.16, both(span(t, 0, life))), far: 19, dark: mix(0.22, 0.75, up) });
    const at = new Vector3(0, mix(-8, 5.2, up), -24);
    sun.position.copy(at);
    set(sun, { force: here });
    for (const [one, size, force] of [[glow, 34, 0.75], [rays, 64, 0.5]] as const) { one.position.copy(at).add(new Vector3(0, 0, one === rays ? -3 : -1)); one.quaternion.copy(eye.quaternion); one.scale.setScalar(size); dye(one, 0xff9a3c); set(one, { time: t, force: up * here * force }); }
    lamp(cast, 0, new Vector3(0, mix(0.5, 6, up), -13), 0xff8a3a, up * 900 * here);
    lamp(cast, 1, won.at.clone().add(new Vector3(0, 1, 4)), 0xffe2b0, 55 * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const p = both(span(t, cue + (13 - tile.at.z) * 0.022, cue + 0.4 + (13 - tile.at.z) * 0.022)) * here;
      tile.turn.slerp(bend(-0.25, 0, 0), p);
      tile.at.y = mix(tile.at.y, 0.75, p) + Math.sin(p * Math.PI) * 0.8;
    }
    end(cast, here);
  } };
}

/** 南: 牌のまわりに、火柱の輪が燃え上がる。熱で、牌が豆のように跳ねる */
function blaze(): Act {
  const props = new Group();
  const fire = (r: number, tall: number) => new Mesh(new CylinderGeometry(r * 1.12, r, tall, 64, 1, true).translate(0, tall / 2, 0), light(`float n = noise(vec2(at.x * ${(r * 5).toFixed(1)}, at.y * 3.0 - time * 3.6)) * 0.65 + noise(vec2(at.x * ${(r * 11).toFixed(1)}, at.y * 6.0 - time * 6.0)) * 0.35; float f = smoothstep(at.y * 0.62, at.y * 0.62 + 0.22, n); gl_FragColor = vec4(mix(vec3(1.0, 0.12, 0.02), vec3(1.0, 0.82, 0.3), f * (1.0 - at.y)), force * f * pow(1.0 - at.y, 0.6));`));
  const walls = [fire(4.4, 7), fire(6.6, 5), fire(9.2, 3.4)];
  const embers = sparks(360, 'float q = fract(seed.x + time * (0.5 + seed.y * 0.5)); float a = seed.y * 40.0 + q * 2.0; float r = 3.0 + seed.z * 7.5; p = vec3(cos(a) * r, q * 11.0, sin(a) * r); glow = 1.0 - q;', 0.17);
  props.add(...walls, embers);
  return { props, still: 0.6, draw(cast) {
    const { t, life, cue, tiles, tall } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 5.4, 0), way: mix(-0.35, 0.25, t / life), down: 0.42, far: mix(20, 16.5, both(span(t, 0, life))), dark: 0.26 });
    for (const [i, wall] of walls.entries()) { const on = out(span(t, cue - 0.2 + i * 0.14, cue + 0.35 + i * 0.14)) * here; wall.scale.set(1, Math.max(0.01, on), 1); wall.rotation.y = t * (i % 2 ? -0.5 : 0.5); set(wall, { time: t + i * 3, force: on * 1.3 }); }
    dye(embers, 0xff8a2a);
    set(embers, { time: t, force: out(span(t, cue - 0.1, cue + 0.3)) * here, tall });
    const flick = 1 + 0.18 * Math.sin(t * 23) * Math.sin(t * 37);
    const on = out(span(t, cue - 0.2, cue + 0.2)) * here;
    lamp(cast, 0, won.at.clone().add(new Vector3(0, -1.5, 3.6)), 0xffa850, (50 + on * 90 * flick) * here);
    lamp(cast, 1, new Vector3(0, 1.6, 0), 0xff4a14, on * 420 * flick);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const q = Math.max(0, t - cue - dice(i) * 0.3) / (0.34 + dice(i + 1) * 0.2);
      const hop = Math.abs(Math.sin(q * Math.PI)) * (0.9 + dice(i + 2) * 2.1) * here;
      tile.at.y += hop;
      tile.turn.premultiply(bend(Math.sin(q * 3) * hop * 0.3, 0, Math.cos(q * 2.3) * hop * 0.3));
    }
    end(cast, here);
  } };
}

/** もみじの葉。先が 7 つに分かれる */
function leaf() {
  const shape = new Shape();
  for (let i = 0; i < 14; i++) { const a = -Math.PI / 2 + 0.24 + (i / 13) * (TURN - 0.48); const r = i % 2 ? 0.5 + 0.5 * Math.sin((i / 13) * Math.PI) ** 1.5 : 0.42; shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  shape.lineTo(0.03, -0.9); shape.lineTo(-0.03, -0.9);
  return shape;
}
/** 西: 夕日の風に乗って、もみじが渦を巻く。牌が、風になでられて傾く */
function maple(): Act {
  const props = new Group();
  const leaves = [0xff3b1e, 0xff8a1e, 0xffc22e].map((color) => { const skin = solid(color, 0.35, 0.8); skin.side = DoubleSide; return crowd(new ExtrudeGeometry(leaf(), { depth: 0.02, bevelEnabled: false }), skin, 50); });
  const glow = halo();
  props.add(...leaves.map(({ mesh }) => mesh), glow);
  return { props, still: 0.6, draw(cast) {
    const { t, life, cue, tiles, eye } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 4.4, 0.5), way: mix(0.5, -0.25, both(span(t, 0, life))), down: 0.33, far: 18, dark: 0.45 });
    const blow = out(span(t, cue - 0.45, cue + 0.5));
    for (const [k, { place, done }] of leaves.entries()) {
      for (let i = 0; i < 50; i++) {
        const d = (n: number) => dice(i * 3 + k * 211 + n);
        const q = (d(0) + t * (0.16 + d(1) * 0.1)) % 1;
        const a = d(2) * TURN + t * (1.3 + d(3) * 0.8);
        const r = 3.4 + d(4) * 8.5;
        // 風上から吹きこまれて、牌のまわりを回りながら落ちる
        const at = new Vector3(Math.cos(a) * r - (1 - blow) * 30, (1 - q) * 11 + 0.2, Math.sin(a) * r);
        place(i, at, bend(t * (2 + d(5) * 3) + i, a, t * 2 + d(6) * 6), (0.38 + d(7) * 0.36) * Math.min(1, q * 8, (1 - q) * 8) * here * open(cast, at));
      }
      done();
    }
    const sun = new Vector3(-19, 5, -12);
    glow.position.copy(sun); glow.quaternion.copy(eye.quaternion); glow.scale.setScalar(22);
    dye(glow, 0xff6a1e);
    set(glow, { force: blow * here * 0.9 });
    lamp(cast, 0, won.at.clone().add(new Vector3(-2.5, 1, 3.4)), 0xffc27a, 75 * here);
    lamp(cast, 1, new Vector3(-12, 5, -5), 0xff6a24, blow * 620 * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const gust = Math.max(0, Math.sin(t * 5 - tile.at.x * 0.35)) * blow * here;
      tile.turn.premultiply(around(AHEAD, -gust * 0.5));
      tile.at.y += gust * 0.45;
    }
    end(cast, here);
  } };
}

/** 北: 氷の柱が、牌から外へ次々に突き出して、雪が横なぐりに吹く */
function blizzard(): Act {
  const props = new Group();
  const ice = crowd(new OctahedronGeometry(1, 0), new MeshStandardMaterial({ color: 0x9fdcff, emissive: 0x2a8fe0, emissiveIntensity: 0.45, roughness: 0.12, metalness: 0.1, flatShading: true }), 64);
  const snow = sparks(700, 'float q = fract(seed.x + time * (0.9 + seed.y * 0.7)); p = vec3(mix(-22.0, 22.0, q), seed.z * 15.0 + sin(time * 3.0 + seed.y * 20.0) * 0.6 - q * 3.0, (seed.w - 0.5) * 30.0); glow = 0.9;', 0.16);
  props.add(ice.mesh, snow);
  return { props, still: 0.7, draw(cast) {
    const { t, life, cue, tiles, tall } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 5, 0), way: mix(-0.6, 0.1, both(span(t, 0, life))), down: 0.44, far: 18.5, dark: 0.3 });
    for (let i = 0; i < 64; i++) {
      const ring = Math.floor(i / 16);
      const a = ((i % 16) / 16) * TURN + ring * 0.2 + dice(i) * 0.25;
      const r = 3 + ring * 2.5 + dice(i + 1);
      const p = out(span(t, cue - 0.1 + ring * 0.12 + dice(i + 2) * 0.06, cue + 0.12 + ring * 0.12)) * here;
      const high = (1.5 + dice(i + 3) * 2.1) * (1 - ring * 0.1);
      // 外へ倒れるように生える
      ice.place(i, new Vector3(Math.cos(a) * r, high * p * 0.55 - 0.3, Math.sin(a) * r), around(new Vector3(Math.sin(a), 0, -Math.cos(a)), -0.42), new Vector3(0.42, high, 0.42).multiplyScalar(Math.max(0.001, p)));
    }
    ice.done();
    dye(snow, 0xdff2ff);
    set(snow, { time: t, force: out(span(t, 0.05, 0.5)) * here, tall });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.5, 3.8)), 0xcfeaff, 75 * here);
    lamp(cast, 1, new Vector3(0, 2.2, 0), 0x3aa4ff, out(span(t, cue - 0.1, cue + 0.2)) * 480 * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const far = Math.hypot(tile.at.x, tile.at.z);
      const p = out(span(t, cue + far * 0.03, cue + 0.25 + far * 0.03)) * here;
      // 氷に押し上げられたまま、凍りつく
      tile.at.y += p * (0.5 + dice(i) * 1.5);
      tile.turn.premultiply(bend((dice(i + 1) - 0.5) * 1.3 * p, 0, (dice(i + 2) - 0.5) * 1.3 * p));
    }
    end(cast, here);
  } };
}

/** 白: 音が消えたように、全部の牌が、ゆっくり宙に浮く。光の殻が広がって、卓が白くなる */
function blank(): Act {
  const props = new Group();
  const shell = new Mesh(new SphereGeometry(1, 48, 32), light('float d = 1.0 - abs(dot(side, see)); gl_FragColor = vec4(vec3(0.9, 0.96, 1.0), force * (pow(d, 2.5) + 0.06));'));
  const dust = sparks(300, 'float a = seed.y * 6.2832 + time * 0.25; float r = 2.0 + seed.z * 11.0; p = vec3(cos(a) * r, fract(seed.x + time * 0.06) * 10.0, sin(a) * r); glow = 0.8;', 0.15);
  const back = halo();
  props.add(shell, dust, back);
  return { props, still: 0.7, draw(cast) {
    const { t, life, cue, tiles, eye, tall } = cast;
    const grow = out(span(t, cue - 0.15, cue + 0.9));
    const { won, here } = stand(cast, { at: new Vector3(0, 5, 0), way: mix(0.1, -0.35, t / life), down: 0.36, far: mix(16, 20, both(span(t, 0, life))), dark: mix(0.3, 1.25, grow) });
    shell.position.copy(won.at);
    shell.scale.setScalar(1 + grow * 21);
    set(shell, { force: (grow > 0 ? 1.1 - grow * 0.75 : 0) * here });
    dye(dust, 0xffffff);
    set(dust, { time: t, force: grow * here, tall });
    back.position.copy(won.at).addScaledVector(won.at.clone().sub(eye.position).normalize(), 2.2);
    back.quaternion.copy(eye.quaternion);
    back.scale.setScalar(6 + grow * 9);
    dye(back, 0xdcebff);
    set(back, { force: (0.35 + grow * 0.5) * here });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.3, 4)), 0xffffff, 60 * here);
    lamp(cast, 1, won.at.clone().add(new Vector3(0, -2.4, 0)), 0xeaf4ff, grow * 330 * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const far = Math.hypot(tile.at.x, tile.at.z);
      const p = both(span(t, cue - 0.1 + far * 0.03, cue + 0.9 + far * 0.03)) * here;
      tile.at.y += p * (1.2 + dice(i) * 5);
      tile.turn.premultiply(bend((dice(i + 1) - 0.5) * 2.2 * p, (dice(i + 2) - 0.5) * 2 * p, (dice(i + 3) - 0.5) * 2.2 * p));
    }
    end(cast, here);
  } };
}

/** 發: 牌がロケットのように打ち上がる。煙と緑の炎で、まわりの牌が吹き飛ぶ。カメラは下から見上げて、追いかける */
function launch(): Act {
  const props = new Group();
  const flame = new Mesh(new ConeGeometry(1, 1, 32, 1, true).rotateX(Math.PI).translate(0, -0.5, 0), light('float n = noise(vec2(at.x * 14.0, at.y * 4.0 + time * 9.0)); gl_FragColor = vec4(mix(vec3(0.1, 1.0, 0.35), vec3(0.95, 1.0, 0.8), at.y * n * 1.4), force * at.y * (0.55 + n * 0.7));'));
  const smoke = sparks(420, 'float q = fract(seed.x + time * 0.9); float a = seed.y * 6.2832; float r = q * (4.0 + seed.z * 10.0); p = vec3(cos(a) * r, 0.4 + seed.w * 1.6 * q + q * q * 1.5, sin(a) * r); glow = (1.0 - q) * 0.8;', 0.55);
  const trail = sparks(300, 'float q = fract(seed.x + time * 2.0); float a = seed.y * 6.2832; p = vec3(cos(a) * q * (0.4 + seed.z * 1.6), -q * (5.0 + seed.w * 7.0), sin(a) * q * (0.4 + seed.z * 1.6)); glow = 1.0 - q;', 0.24);
  const ring = wave();
  props.add(flame, smoke, trail, ring);
  return { props, still: 0.35, draw(cast) {
    const { t, life, cue, tiles, still, tall } = cast;
    const fly = still ? 0 : Math.max(0, t - cue);
    const back = still ? 0 : both(span(t, life - 0.75, life - 0.1));
    const high = (fly * 3 + fly * fly * 9) * (1 - back);
    const at = new Vector3(0, 2.6 + Math.min(17, high), 0);
    const { won, here } = stand(cast, { at, aim: at.clone().lerp(new Vector3(0, 3, 0), 0.25), way: mix(0.5, 0.15, t / life), down: mix(0.3, -0.02, both(span(fly, 0, 0.6)) * (1 - back)), far: 17, dark: 0.34 });
    if (!still) { const shake = 0.06 * span(t, 0.1, cue) * here; won.at.x += Math.sin(t * 95) * shake; won.at.z += Math.cos(t * 88) * shake; }
    const on = out(span(t, cue - 0.35, cue)) * (1 - back) * here;
    const base = won.at.clone().add(new Vector3(0, -1.85, 0));
    flame.position.copy(base);
    flame.scale.set(1.05 * on + 0.001, (1.6 + 4.6 * out(span(fly, 0, 0.4))) * on * (1 + 0.1 * Math.sin(t * 60)) + 0.001, 0.7 * on + 0.001);
    set(flame, { time: t, force: on * 1.2 });
    trail.position.copy(base);
    dye(trail, 0x8dffb0);
    set(trail, { time: t, force: on, tall });
    dye(smoke, 0xb9d8c4);
    set(smoke, { time: t, force: on * (1 - span(fly, 0.5, 1)) * 0.5, tall });
    const q = span(t, cue, cue + 0.7);
    ring.position.set(0, 0.12, 0);
    ring.scale.setScalar(1 + out(q) * 17);
    dye(ring, 0x5dffa0);
    set(ring, { force: q > 0 && q < 1 ? 1 - q : 0 });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.5, 3.8)), 0xe6ffe8, 70 * here);
    lamp(cast, 1, base.clone().add(new Vector3(0, -1, 0)), 0x35ff7a, on * 480);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const far = Math.hypot(tile.at.x, tile.at.z) || 1;
      const s = Math.max(0, t - cue + 0.1 - far * 0.02);
      const force = Math.max(0, 1 - far / 15) * (1 - both(span(t, life - 0.65, life - 0.05)));
      const push = out(clamp(s / 0.8)) * 6.5 * force;
      tile.at.x += (tile.at.x / far) * push;
      tile.at.z += (tile.at.z / far) * push;
      tile.at.y += Math.max(0, 9 * s - 7 * s * s) * force;
      tile.turn.premultiply(bend(s * 7 * (dice(i) - 0.3) * force, s * 4 * force, s * 7 * (dice(i + 1) - 0.5) * force));
    }
    end(cast, here);
  } };
}

/** 一萬: 牌が卓を、太鼓のように 4 回打つ。打つたびに輪が広がって、全部の牌が跳ね上がる */
function drum(): Act {
  const props = new Group();
  const rings = Array.from({ length: 4 }, wave);
  const chips = sparks(200, 'float a = seed.y * 6.2832; float q = clamp(time * (1.6 + seed.x), 0.0, 1.0); float r = q * (2.0 + seed.z * 7.0); p = vec3(cos(a) * r, sin(q * 3.1416) * (1.0 + seed.w * 2.6), sin(a) * r); glow = 1.0 - q;', 0.22);
  props.add(...rings, chips);
  return { props, still: 0.3, draw(cast) {
    const { t, life, cue, tiles, still, tall } = cast;
    const beats = Array.from({ length: 4 }, (_, i) => cue + i * 0.32);
    // 次に打つまで、跳ね上がって、落ちてくる
    const last = beats.findLast((one) => t >= one);
    const next = beats.find((one) => t < one);
    const lift = still ? 0 : last === undefined ? Math.sin(span(t, 0, cue) * Math.PI * 0.5) * (1 - span(t, cue - 0.09, cue) ** 2) * 2.6 : next === undefined ? 0 : Math.sin(span(t, last, next) * Math.PI) * 2.6;
    const { won, here } = stand(cast, { at: new Vector3(0, 2 + lift, 0.5), aim: new Vector3(0, 2.6, 0.5), way: mix(-0.2, 0.2, t / life), down: 0.3, far: 17, dark: 0.36 });
    const since = last === undefined ? 9 : t - last;
    const beat = Math.exp(-since * 9);
    won.size *= 1 + beat * 0.1;
    for (const [i, ring] of rings.entries()) { const q = span(t, beats[i]!, beats[i]! + 0.75); ring.position.set(0, 0.1 + i * 0.01, 0.5); ring.scale.setScalar(1.5 + out(q) * 17); dye(ring, i % 2 ? 0xff4a2a : 0xffc83a); set(ring, { force: q > 0 && q < 1 ? (1 - q) * 1.3 * here : 0 }); }
    chips.position.set(0, 0.2, 0.5);
    dye(chips, 0xffd27a);
    set(chips, { time: since, force: since < 1 ? here : 0, tall });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.6, 3.8)), 0xfff0d8, (60 + beat * 50) * here);
    lamp(cast, 1, new Vector3(0, 1, 0.5), 0xff5a24, beat * 520 * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const far = Math.hypot(tile.at.x, tile.at.z);
      for (const one of beats) { const s = t - one - far * 0.018; if (s > 0 && s < 0.3) { const hop = Math.sin((s / 0.3) * Math.PI) * (1.9 - far * 0.07) * here; tile.at.y += hop; tile.turn.premultiply(bend((dice(i) - 0.5) * hop * 0.5, 0, (dice(i + 1) - 0.5) * hop * 0.5)); } }
    }
    end(cast, here);
  } };
}

/** 歯車の形 */
function cog(teeth: number, r: number) {
  const shape = new Shape();
  for (let i = 0; i < teeth * 4; i++) { const a = ((i + 0.5) / (teeth * 4)) * TURN; const far = i % 4 < 2 ? r : r - 0.62; shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * far, Math.sin(a) * far); }
  const hole = new Path(); hole.absarc(0, 0, r * 0.32, 0, TURN, true); shape.holes.push(hole);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TURN; const one = new Path(); one.absarc(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.14, 0, TURN, true); shape.holes.push(one); }
  return new ExtrudeGeometry(shape, { depth: 0.45, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1, curveSegments: 10 }).rotateX(-Math.PI / 2);
}
/** 一筒: 卓から金の歯車がせり上がって、かみ合って回る。牌は、その真ん中で回る */
function gears(): Act {
  const props = new Group();
  const gold = new MeshStandardMaterial({ color: 0xffb52e, metalness: 0.55, roughness: 0.3, emissive: 0x7a3c00, emissiveIntensity: 0.5 });
  const bronze = new MeshStandardMaterial({ color: 0xd9743a, metalness: 0.55, roughness: 0.35, emissive: 0x5a1c00, emissiveIntensity: 0.5 });
  // [歯の数, 半径, x, z]。かみ合うように、中心のあいだは、半径の和より少し短い
  const kit = ([[20, 5, 0, 0], [12, 3.1, 7.4, -1.6], [12, 3.1, -7.1, 2.6], [16, 4, -5.6, -6.3], [16, 4, 5.9, 6]] as const).map(([teeth, r, x, z], i) => { const mesh = new Mesh(cog(teeth, r), i % 2 ? bronze : gold); props.add(mesh); return { mesh, teeth, x, z }; });
  const glint = sparks(160, 'float q = fract(seed.x + time * 1.6); float a = seed.y * 6.2832; float r = 5.0 + q * 3.0; p = vec3(cos(a) * r, 1.0 + sin(q * 3.1416) * (1.0 + seed.z * 2.0), sin(a) * r); glow = 1.0 - q;', 0.18);
  props.add(glint);
  return { props, still: 0.6, draw(cast) {
    const { t, life, cue, tiles, still, tall } = cast;
    const drive = still ? 0 : Math.max(0, t - cue) * 1.9;
    const { won, here } = stand(cast, { at: new Vector3(0, 4.1, 0), way: mix(0.45, 0, t / life), down: mix(0.62, 0.46, both(span(t, 0, life))), far: 20, dark: 0.45 });
    if (!still) won.at.y += Math.sin(t * 6) * 0.1 * here;
    for (const [i, { mesh, teeth, x, z }] of kit.entries()) {
      const up = out(span(t, cue - 0.45 + i * 0.06, cue - 0.1 + i * 0.06)) * here;
      mesh.position.set(x, mix(-1.2, 0.95, up), z);
      mesh.rotation.y = (i ? -1 : 1) * drive * (20 / teeth) + (i ? Math.PI / teeth : 0);
      mesh.visible = up > 0.01;
    }
    dye(glint, 0xffe08a);
    set(glint, { time: t, force: (still ? 1 : span(t, cue, cue + 0.1)) * here, tall });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.6, 4)), 0xfff2d0, 85 * here);
    lamp(cast, 1, new Vector3(Math.cos(t * 2) * 6, 4.5, Math.sin(t * 2) * 6), 0xffb84a, 260 * out(span(t, cue - 0.3, cue)) * here);
    // 牌は、歯車に乗って、いっしょに回る
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const up = out(span(t, cue - 0.45, cue - 0.1)) * here;
      const spin = around(UP, (Math.hypot(tile.at.x, tile.at.z) < 9 ? 1 : 0) * drive * (1 - both(span(t, life - 0.6, life - 0.05))));
      tile.at.applyQuaternion(spin);
      tile.at.y += up * 1.5;
      tile.turn.premultiply(spin);
    }
    end(cast, here);
  } };
}

/** 一索: 卓の牌が集まって、孔雀の羽になる。扇のように開いて、目玉の模様が光る */
function peacock(): Act {
  const props = new Group();
  const eyes = Array.from({ length: 11 }, () => new Mesh(new PlaneGeometry(1, 1), light('float d = length((at - 0.5) * vec2(1.0, 0.8)) * 2.0; vec3 c = mix(vec3(0.1, 0.3, 1.0), vec3(0.1, 1.0, 0.6), smoothstep(0.2, 0.5, d)); c = mix(c, vec3(1.0, 0.8, 0.2), smoothstep(0.5, 0.75, d)); gl_FragColor = vec4(c, force * (1.0 - smoothstep(0.7, 0.9, d)));')));
  const back = halo();
  props.add(...eyes, back);
  return { props, still: 0.7, draw(cast) {
    const { t, life, cue, tiles, eye, still } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 3.1, 1), aim: new Vector3(0, 5, 0), way: mix(-0.32, 0.18, both(span(t, 0, life))), down: 0.2, far: 21, dark: 0.45 });
    const open = still ? 1 : out(span(t, cue, cue + 0.55));
    const sway = still ? 0 : Math.sin(t * 3.4) * 0.035;
    /** 扇の上の場所。a は -1 から 1 */
    const at = (a: number, r: number) => { const way = Math.PI / 2 - a * open * 1.42 + sway; return new Vector3(Math.cos(way) * r, 2.6 + Math.sin(way) * r, -0.8 - r * 0.12); };
    const crew = [...tiles.keys()].filter((i) => loose(cast, tiles[i]!, i));
    for (const [k, i] of crew.entries()) {
      const tile = tiles[i]!;
      const row = Math.floor(k / 11);
      const a = spread(k % 11, 11);
      const p = both(span(t, 0.05 + dice(i) * 0.15, cue - 0.05 + dice(i) * 0.15)) * (1 - both(span(t, life - 0.6 - dice(i) * 0.1, life - 0.04)));
      tile.at.lerp(at(a + (row % 2 ? 0.05 : -0.05), 3.4 + row * 0.82), p);
      tile.turn.slerp(around(AHEAD, -a * open * 1.42 + sway), p);
    }
    for (const [i, one] of eyes.entries()) { const a = spread(i, 11); one.position.copy(at(a, 9.3)).add(new Vector3(0, 0, 1)); one.rotation.z = -a * open * 1.42; const p = out(span(t, cue + 0.3 + Math.abs(a) * 0.2, cue + 0.55 + Math.abs(a) * 0.2)) * here; one.scale.setScalar(2 * p + 0.001); set(one, { force: still ? here : p }); }
    back.position.set(0, 5, -4); back.quaternion.copy(eye.quaternion); back.scale.setScalar(24);
    dye(back, 0x1fbf8a);
    set(back, { force: open * 0.4 * here });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.6, 4)), 0xf2ffe8, 75 * here);
    lamp(cast, 1, new Vector3(0, 6, 5), 0x36e0b0, open * 420 * here);
    rest(cast, 1 - here);
  } };
}

/** 赤い五: 牌が並んで、卓の上に大きな五芒星を描く。5 つの角から、赤い光の柱が立つ */
function star(): Act {
  const props = new Group();
  const pillars = Array.from({ length: 5 }, () => new Mesh(new CylinderGeometry(0.55, 0.9, 14, 24, 1, true).translate(0, 7, 0), light('float d = abs(dot(side, see)); float n = noise(vec2(at.x * 8.0, at.y * 5.0 - time * 5.0)); gl_FragColor = vec4(mix(vec3(1.0, 0.08, 0.12), vec3(1.0, 0.75, 0.5), d * d * n), force * d * (1.0 - at.y) * (0.7 + n * 0.6));')));
  const ring = wave();
  props.add(...pillars, ring);
  return { props, still: 0.7, draw(cast) {
    const { t, life, cue, tiles, still } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 4.3, 0), way: mix(-0.25, 0.3, t / life), down: mix(0.5, 0.72, both(span(t, 0, cue + 0.3))), far: 21, dark: 0.34 });
    const spin = still ? 0 : Math.max(0, t - cue) * 0.55;
    const point = (i: number) => { const a = -Math.PI / 2 + (i * 2 / 5) * TURN + spin; return new Vector3(Math.cos(a) * 9.4, 0.5, Math.sin(a) * 9.4); };
    const crew = [...tiles.keys()].filter((i) => loose(cast, tiles[i]!, i));
    for (const [k, i] of crew.entries()) {
      const tile = tiles[i]!;
      const along = (k / crew.length) * 5;
      const side = Math.floor(along);
      const [from, to] = [point(side), point(side + 1)];
      // 一筆書きのように、順に並ぶ
      const late = (k / crew.length) * 0.3;
      const p = both(span(t, late, cue - 0.05 + late)) * (1 - both(span(t, life - 0.6, life - 0.05)));
      const line = from.clone().lerp(to, along - side);
      tile.at.lerp(line.setY(0.5 + Math.sin(p * Math.PI) * 2.6), p);
      tile.turn.slerp(around(UP, Math.atan2(-(to.z - from.z), to.x - from.x)).multiply(bend(-Math.PI / 2, 0, 0)), p);
    }
    for (const [i, one] of pillars.entries()) { const p = out(span(t, cue + i * 0.07, cue + 0.25 + i * 0.07)) * here; one.position.copy(point(i)).setY(0); one.scale.set(p + 0.001, p + 0.001, p + 0.001); set(one, { time: t + i, force: p * 1.1 }); }
    const q = span(t, cue + 0.3, cue + 1);
    ring.position.set(0, 0.1, 0); ring.scale.setScalar(2 + out(q) * 15); dye(ring, 0xff3a4a);
    set(ring, { force: q > 0 && q < 1 ? 1 - q : 0 });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 1, 4)), 0xfff0ea, 75 * here);
    lamp(cast, 1, new Vector3(0, 1.8, 0), 0xff2038, out(span(t, cue, cue + 0.2)) * 460 * here);
    end(cast, here);
  } };
}

/** 萬子: 牌の数だけ、のぼりが空から突き刺さって、はためく */
function banners(): Act {
  const props = new Group();
  const poles = crowd(new CylinderGeometry(0.09, 0.09, 8.4, 10).translate(0, 4.2, 0), solid(0x3a2414, 0, 0.6), 9);
  const caps = crowd(new SphereGeometry(0.22, 16, 12), solid(0xffcf4a, 0.5, 0.3), 9);
  const cloths = Array.from({ length: 9 }, (_, i) => {
    const shape = new PlaneGeometry(1.75, 5.6, 10, 16);
    const skin = solid(i % 2 ? 0xf7ecd6 : 0xd01c30, 0.12, 0.85); skin.side = DoubleSide;
    return new Mesh(shape, skin);
  });
  const flat = cloths.map(({ geometry }) => geometry.getAttribute('position').clone());
  const rings = Array.from({ length: 9 }, wave);
  props.add(poles.mesh, caps.mesh, ...cloths, ...rings);
  return { props, still: 0.7, draw(cast) {
    const { t, life, cue, beats, tiles, still } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 3.4, 2.6), aim: new Vector3(0, 4.2, 0), way: mix(0.3, -0.18, both(span(t, 0, life))), down: 0.23, far: 20, dark: 0.55 });
    const spots = Array.from({ length: 9 }, (_, i) => { const a = spread(i, beats); return { at: new Vector3(a * Math.min(8.6, 1.3 + beats * 0.95) * narrow(cast), 0, -3.4 + Math.abs(a) * 2.6), born: cue - 0.15 + Math.abs(a) * 0.05 * beats * 0.6 }; });
    for (const [i, { at, born }] of spots.entries()) {
      const fall = i < beats ? still ? 1 : span(t, born - 0.16, born) ** 2 : 0;
      const shake = t > born && !still ? Math.sin((t - born) * 30) * 0.09 * Math.exp(-(t - born) * 7) : 0;
      const size = fall ? here : 0;
      const foot = at.clone().setY(mix(14, -0.3, fall));
      const lean = around(AHEAD, shake);
      poles.place(i, foot, lean, size);
      caps.place(i, foot.clone().add(new Vector3(0, 8.5, 0).applyQuaternion(lean)), lean, size);
      const cloth = cloths[i]!;
      cloth.visible = size > 0.01;
      cloth.scale.setScalar(Math.max(0.001, size));
      cloth.position.copy(foot).add(new Vector3(0.96, 5.5, 0));
      const spot = cloth.geometry.getAttribute('position');
      // 竿から遠いほど、大きくはためく
      for (let k = 0; k < spot.count; k++) { const [x, y] = [flat[i]!.getX(k), flat[i]!.getY(k)]; const free = (x + 0.87) / 1.75; spot.setZ(k, Math.sin(free * 4 - t * 11 + y * 0.9 + i) * 0.34 * free); }
      spot.needsUpdate = true;
      cloth.geometry.computeVertexNormals();
      const ring = rings[i]!;
      const q = i < beats ? span(t, born, born + 0.5) : 0;
      ring.position.copy(at).setY(0.1); ring.scale.setScalar(0.4 + out(q) * 4); dye(ring, 0xffc83a);
      set(ring, { force: q > 0 && q < 1 ? 1 - q : 0 });
    }
    poles.done(); caps.done();
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.8, 4)), 0xfff2dc, 80 * here);
    lamp(cast, 1, new Vector3(0, 8, -1.5), 0xffb070, 420 * out(span(t, cue - 0.2, cue)) * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) for (const { at, born } of spots.slice(0, beats)) {
      const far = Math.hypot(tile.at.x - at.x, tile.at.z - at.z);
      const s = t - born - far * 0.02;
      if (far < 4.5 && s > 0 && s < 0.36) { const hop = Math.sin((s / 0.36) * Math.PI) * (1 - far / 4.5) * 1.8 * here; tile.at.y += hop; tile.turn.premultiply(bend((dice(i) - 0.5) * hop, 0, (dice(i + 1) - 0.5) * hop)); }
    }
    end(cast, here);
  } };
}

/** 筒子: 牌の数だけ、光る輪が重なって、天球儀のように、牌のまわりを回る */
function orbits(): Act {
  const props = new Group();
  const hoops = Array.from({ length: 9 }, (_, i) => { const skin = solid([0x2fa8ff, 0xff4a5a, 0x33d17a][i % 3]!, 0.9, 0.3); const mesh = new Mesh(new TorusGeometry(1, 0.022, 12, 96), skin); props.add(mesh); return mesh; });
  const beads = crowd(new SphereGeometry(0.26, 16, 12), solid(0xffffff, 1, 0.3), 9);
  const back = halo();
  props.add(beads.mesh, back);
  return { props, still: 0.6, draw(cast) {
    const { t, life, cue, beats, tiles, eye, still } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 5.6, 0), size: 2.4, way: mix(-0.1, 0.35, t / life), down: 0.3, far: mix(24, 19, out(span(t, 0, cue + 0.4))), dark: 0.34 });
    for (const [i, hoop] of hoops.entries()) {
      const p = i < beats ? out(span(t, cue - 0.3 + i * 0.05, cue + 0.15 + i * 0.05)) * here : 0;
      // 遠くから縮んできて、自分の軌道に収まる
      const r = (3.1 + i * 0.4) * mix(4, 1, p);
      // 牌の前を横切らないように、こちらを向いたまま、かたむきだけを回す
      const now = still ? 0 : t;
      const turn = eye.quaternion.clone().multiply(bend(0.78 * Math.sin(now * 2.1 + i * 1.3), 0.78 * Math.cos(now * 1.7 + i * 1.9), 0));
      hoop.visible = p > 0.01;
      hoop.position.copy(won.at); hoop.quaternion.copy(turn); hoop.scale.setScalar(Math.max(0.001, r * Math.min(1, p * 3)));
      const a = t * (3.4 - i * 0.2) + i;
      beads.place(i, new Vector3(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(turn).add(won.at), turn, p);
    }
    beads.done();
    const on = out(span(t, cue - 0.1, cue + 0.3)) * here;
    back.position.copy(won.at).addScaledVector(won.at.clone().sub(eye.position).normalize(), 2); back.quaternion.copy(eye.quaternion); back.scale.setScalar(13);
    dye(back, 0x4a8cff);
    set(back, { force: on * 0.55 });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.4, 3.8)), 0xf0f6ff, 62 * here);
    lamp(cast, 1, won.at.clone().add(new Vector3(0, -2.2, 0)), 0x4aa0ff, on * 380);
    // 卓の牌も、小さな輪になって、ゆっくり回る
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) {
      const p = both(span(t, cue - 0.2 + dice(i) * 0.2, cue + 0.4 + dice(i) * 0.2)) * (1 - both(span(t, life - 0.6, life - 0.05)));
      const a = Math.atan2(tile.at.z, tile.at.x) + Math.max(0, t - cue) * 1.2;
      const r = Math.hypot(tile.at.x, tile.at.z);
      tile.at.lerp(new Vector3(Math.cos(a) * r, 0.7 + Math.sin(a * 3 + t * 4) * 0.35, Math.sin(a) * r), p);
      tile.turn.premultiply(around(UP, -Math.max(0, t - cue) * 1.2 * p));
    }
    end(cast, here);
  } };
}

/** 索子: 牌の数だけ、竹が卓を突き破って、節を鳴らしながら伸びる。葉が開いて、舞う */
function shoots(): Act {
  const props = new Group();
  const PARTS = 8;
  const stem = crowd(new CylinderGeometry(0.4, 0.43, 1.42, 16), solid(0x3fae4c, 0.18, 0.4), 9 * PARTS);
  const knot = crowd(new TorusGeometry(0.42, 0.06, 8, 20).rotateX(Math.PI / 2), solid(0xd8f0a0, 0.2, 0.5), 9 * PARTS);
  const blade = new Shape(); blade.moveTo(0, 0); blade.quadraticCurveTo(0.24, 0.7, 0, 1.9); blade.quadraticCurveTo(-0.24, 0.7, 0, 0);
  const skin = solid(0x67d84f, 0.3, 0.7); skin.side = DoubleSide;
  const leaves = crowd(new ExtrudeGeometry(blade, { depth: 0.01, bevelEnabled: false }), skin, 9 * 9);
  const fire = sparks(160, 'float q = fract(seed.x + time * 0.35); float a = seed.y * 6.2832 + time; float r = 2.5 + seed.z * 8.0; p = vec3(cos(a) * r, 0.5 + q * 8.0 + sin(time * 2.0 + seed.w * 9.0) * 0.5, sin(a) * r); glow = sin(q * 3.1416);', 0.2);
  props.add(stem.mesh, knot.mesh, leaves.mesh, fire);
  return { props, still: 0.75, draw(cast) {
    const { t, life, cue, beats, tiles, still, tall } = cast;
    const { won, here } = stand(cast, { at: new Vector3(0, 3.5, 3), aim: new Vector3(0, 4.6, 0), way: mix(-0.3, 0.2, both(span(t, 0, life))), down: mix(0.42, 0.14, both(span(t, 0, cue + 0.5))), far: 20, dark: 0.45 });
    const spots = Array.from({ length: 9 }, (_, i) => { const a = spread(i, beats); return { at: new Vector3(a * Math.min(8.4, 1.4 + beats * 0.9) * narrow(cast), 0, -2.6 + (i % 2 ? -1.6 : 0) + Math.abs(a) * 2), born: cue - 0.25 + Math.abs(a) * 0.3, high: 6.5 + dice(i) * 3.5 }; });
    for (const [i, { at, born, high }] of spots.entries()) {
      const grow = i < beats ? (still ? 1 : out(span(t, born, born + 0.7))) * here : 0;
      const top = high * grow;
      const lean = (y: number) => Math.sin(t * 2.2 + i) * 0.012 * y * y * (still ? 0 : 1);
      for (let k = 0; k < PARTS; k++) {
        const y = top - 0.7 - k * 1.45;
        const size = grow > 0.01 && y > -1.2 ? 1 - Math.max(0, 1 - k) * 0.25 : 0;
        stem.place(i * PARTS + k, new Vector3(at.x + lean(Math.max(0, y)), y, at.z), bend(0, 0, 0), new Vector3(size, size ? 1 : 0, size));
        knot.place(i * PARTS + k, new Vector3(at.x + lean(Math.max(0, y)), y + 0.72, at.z), bend(0, 0, 0), size);
      }
      for (let k = 0; k < 9; k++) {
        const p = i < beats ? (still ? 1 : out(span(t, born + 0.45 + k * 0.02, born + 0.8 + k * 0.02))) * here : 0;
        const y = top - 0.6 - Math.floor(k / 3) * 1.45;
        const a = k * 2.4 + i;
        leaves.place(i * 9 + k, new Vector3(at.x + lean(Math.max(0, y)) + Math.cos(a) * 0.35, y, at.z + Math.sin(a) * 0.35), around(UP, -a).multiply(bend(0, 0, -1.25 - Math.sin(t * 5 + k) * 0.12)), p);
      }
    }
    stem.done(); knot.done(); leaves.done();
    dye(fire, 0xd8ff6a);
    set(fire, { time: t, force: out(span(t, cue, cue + 0.5)) * here, tall });
    lamp(cast, 0, won.at.clone().add(new Vector3(0, 0.8, 4)), 0xfbffe8, 75 * here);
    lamp(cast, 1, new Vector3(0, 8, -1.5), 0x9dff6a, 380 * out(span(t, cue - 0.2, cue + 0.1)) * here);
    for (const [i, tile] of tiles.entries()) if (loose(cast, tile, i)) for (const { at, born } of spots.slice(0, beats)) {
      const [dx, dz] = [tile.at.x - at.x, tile.at.z - at.z];
      const far = Math.hypot(dx, dz) || 1;
      if (far > 2.4) continue;
      const p = out(span(t, born, born + 0.25)) * here * (1 - far / 2.4);
      tile.at.add(new Vector3((dx / far) * 1.7 * p, 1.1 * p, (dz / far) * 1.7 * p));
      tile.turn.premultiply(around(new Vector3(dz / far, 0, -dx / far), p * 1.1));
    }
    end(cast, here);
  } };
}

export const prizes = () => ({ 東: sunrise(), 南: blaze(), 西: maple(), 北: blizzard(), 白: blank(), 發: launch(), 一萬: drum(), 一筒: gears(), 一索: peacock(), 赤五: star(), 萬子: banners(), 筒子: orbits(), 索子: shoots() });
