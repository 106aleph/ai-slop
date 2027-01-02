// 対局の途中の演出。鳴き、北、ドラ、局の始まり、聴牌、立直、放銃、流局。
// カメラは動かさない。打つ人が、次の牌を選んでいるため。牌は写しを動かすだけなので、対局の進み方も、待つ時間も変わらない。
// 光の色と強さ、粒と輪は、あがりの演出と同じ部品を使って、そろえる。
import { BoxGeometry, type Camera, ConeGeometry, CylinderGeometry, Group, Mesh, PlaneGeometry, type PointLight, Quaternion, Vector3 } from 'three';
import { around, bend, both, clamp, crowd, dice, dye, halo, light, mix, out, set, span, sparks, TURN, UP, wave, type Pose } from './props.ts';
import { solid, v } from './stage.ts';

/** 1 コマ分。tiles は写しで、goal はその牌が落ち着く場所 */
export interface Beat {
  t: number; life: number;
  /** 主役の牌。鳴いた牌や、めくれたドラ */
  marks: readonly number[];
  /** ほかに動かす牌。河の牌など */
  flock: readonly number[];
  tiles: Pose[]; goal: readonly Pose[];
  /** その席の向き。自分の席なら、回さない */
  way: Quaternion;
  /** 何人めの立直か */
  n: number;
  color: number; tall: number; still: boolean;
  lights: readonly PointLight[]; room: (bright: number) => void; home: Camera;
}
export interface Moment { readonly props: Group; readonly still: number; draw(beat: Beat): void }

// ---- 部品 ----

/** 出て、消える。0 から 1 */
const glowing = (t: number, life: number, quick = 0.12, slow = 0.4) => span(t, 0, quick) * (1 - span(t, life - slow, life));
const middle = ({ marks, goal }: Beat) => { const at = v(0, 0, 0); for (const i of marks) at.add(goal[i]!.at); return at.multiplyScalar(1 / Math.max(1, marks.length)); };
const shine = ({ lights }: Beat, i: number, at: Vector3, color: number, force: number) => { const one = lights[i]!; one.position.copy(at); one.color.set(color); one.intensity = force; };
/** 輪が、at から広がる */
const spread = (ring: Mesh, at: Vector3, t: number, from: number, long: number, size: number, color: number, force = 1) => { const q = span(t, from, from + long); ring.position.set(at.x, 0.1, at.z); ring.scale.setScalar(0.4 + out(q) * size); dye(ring, color); set(ring, { force: q > 0 && q < 1 ? (1 - q) * force : 0 }); };
/** いつもカメラを向く光 */
const glow = (mesh: Mesh, { home }: Beat, at: Vector3, size: number, color: number, force: number) => { mesh.position.copy(at); mesh.quaternion.copy(home.quaternion); mesh.scale.setScalar(size); dye(mesh, color); set(mesh, { force }); };
/** 粒。一度だけ飛び散って落ちる。time が 0 より前は見えない */
const splash = (count: number, wide: number, high: number, size = 0.3) => sparks(count, `float a = seed.x * 6.2832; float q = time * (0.8 + seed.y * 0.5); p = vec3(cos(a) * seed.z * ${wide.toFixed(1)} * (1.0 - exp(-q * 3.0)), max(0.0, ${high.toFixed(1)} * (0.3 + seed.w) * q * 2.4 - 9.0 * q * q), sin(a) * seed.z * ${wide.toFixed(1)} * (1.0 - exp(-q * 3.0))); glow = step(0.0, time) * max(0.0, 1.0 - q);`, size);
const throwing = (dots: ReturnType<typeof splash>, at: Vector3, time: number, tall: number, color: number, force = 1.3, party = 0) => { dots.position.copy(at); dye(dots, color); set(dots, { time, force, tall, party }); };
/** 光の柱 */
const pillar = (r: number, high: number) => new Mesh(new CylinderGeometry(r * 0.8, r, high, 32, 1, true).translate(0, high / 2, 0), light('float d = abs(dot(side, see)); gl_FragColor = vec4(mix(color, vec3(1.0), d * 0.55), force * d * d * pow(1.0 - at.y, 1.4));'));
/** 卓に走る、光るひび */
const cracks = () => { const mesh = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x) / 6.2832 * 9.0; a += (noise(vec2(r * 9.0, floor(a + 0.5))) - 0.5) * 0.7; float way = abs(fract(a) - 0.5); float line = 1.0 - smoothstep(0.0, 0.05 / (r + 0.12), way * r); gl_FragColor = vec4(mix(color, vec3(1.0), line * 0.5), line * step(r, time) * (1.0 - r) * force);')); mesh.rotation.x = -Math.PI / 2; return mesh; };
/** 稲妻。上から at まで、折れ曲がって落ちる */
function bolt(color: number) {
  const skin = solid(color, 2.2);
  const parts = crowd(new BoxGeometry(1, 1, 1), skin, 14);
  return { mesh: parts.mesh, skin, draw(at: Vector3, seed: number, force: number) {
    let from = at.clone();
    for (let i = 0; i < 14; i++) {
      const up = ((i + 1) / 14) * 17;
      const to = at.clone().add(v((dice(seed + i) - 0.5) * 2.6 * Math.min(1, i / 2), up, (dice(seed + i + 50) - 0.5) * 1.6 * Math.min(1, i / 2)));
      const way = to.clone().sub(from);
      const thick = force * (0.1 + i * 0.012);
      parts.place(i, from.clone().add(to).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(UP, way.clone().normalize()), new Vector3(thick, way.length() * 1.04 * (force > 0 ? 1 : 0), thick));
      from = to;
    }
    parts.done();
  } };
}

// ---- 鳴き ----

/** ポン: 3 枚が、上から順に叩きつけられる */
function pon(): Moment {
  const props = new Group();
  const rings = [wave(), wave(), wave()];
  const dots = splash(150, 4.5, 4);
  const spot = halo();
  props.add(...rings, dots, spot);
  return { props, still: 0.35, draw(beat) {
    const { t, life, marks, tiles, goal, tall, still } = beat;
    const at = middle(beat);
    for (const [k, i] of marks.entries()) {
      const land = 0.2 + k * 0.1;
      const p = span(t, land - 0.2, land);
      if (!still) { tiles[i]!.at.copy(goal[i]!.at).add(v(0, (1 - p * p) * 6, 0)); tiles[i]!.turn.copy(goal[i]!.turn).multiply(bend((1 - p) * (k - 1) * 1.2, 0, 0)); }
      spread(rings[k]!, goal[i]!.at, t, land, 0.55, 4 + k, 0xff8a1a, 1.1);
    }
    throwing(dots, at, t - 0.4, tall, 0xff8a1a);
    const force = glowing(t, life) * span(t, 0.2, 0.4);
    glow(spot, beat, at.clone().setY(1.2), 9, 0xff7a10, 0.6 * force);
    shine(beat, 0, at.clone().setY(4), 0xff9040, 160 * force);
  } };
}

/** チー: 3 枚が、列車のようにつながって、光の線路をすべってくる */
function chi(): Moment {
  const props = new Group();
  const rails = Array.from({ length: 3 }, () => { const rail = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), light('float d = abs(at.y - 0.5) * 2.0; gl_FragColor = vec4(mix(color, vec3(1.0), pow(1.0 - d, 6.0)), pow(1.0 - d, 1.6) * at.x * force);')); return rail; });
  const dots = sparks(130, 'float q = fract(seed.x + time * 1.4); p = vec3(-q * 13.0, 0.5 + seed.y * 1.2 + q * seed.w, (seed.z - 0.5) * 2.0); glow = (1.0 - q);', 0.24);
  props.add(...rails, dots);
  return { props, still: 0.4, draw(beat) {
    const { t, life, marks, tiles, goal, way, tall, still } = beat;
    const along = v(1, 0, 0).applyQuaternion(way);
    const order = [...marks].sort((a, b) => goal[b]!.at.dot(along) - goal[a]!.at.dot(along));
    const force = glowing(t, life, 0.08, 0.5);
    for (const [k, i] of order.entries()) {
      const p = out(span(t, k * 0.07, 0.42 + k * 0.07));
      if (!still) { tiles[i]!.at.copy(goal[i]!.at).addScaledVector(along, -14 * (1 - p)).add(v(0, Math.sin(p * Math.PI) * 0.6, 0)); tiles[i]!.turn.copy(goal[i]!.turn); }
      const rail = rails[k]!;
      const long = 15 * (1 - span(t, 0.45, life) * 0.7);
      rail.position.copy(goal[i]!.at).addScaledVector(along, -long / 2).setY(0.12);
      rail.quaternion.copy(way); rail.scale.set(long, 1, 1.1);
      dye(rail, 0x3dffb0); set(rail, { force: 0.9 * force });
    }
    const at = middle(beat);
    dots.position.copy(at); dots.quaternion.copy(way); dye(dots, 0x7affc8); set(dots, { time: t, force, tall });
    shine(beat, 0, at.clone().setY(4), 0x50ffb8, 130 * force);
  } };
}

/** カン: 4 枚が浮いて、いっせいに落ちる。卓に光のひびが走って、柱が立つ */
function kan(): Moment {
  const props = new Group();
  const floor = cracks();
  const beam = pillar(2.3, 15);
  const ring = wave();
  const dots = splash(240, 7, 7, 0.36);
  props.add(floor, beam, ring, dots);
  return { props, still: 0.45, draw(beat) {
    const { t, life, marks, tiles, goal, tall, still } = beat;
    const at = middle(beat);
    const land = 0.5;
    const high = out(span(t, 0, 0.3)) * (1 - span(t, 0.38, land) ** 2) * 4.4;
    if (!still) for (const [k, i] of marks.entries()) { tiles[i]!.at.copy(goal[i]!.at).add(v(0, high, 0)); tiles[i]!.turn.copy(around(UP, high * 0.12 * (k - 1.5))).multiply(goal[i]!.turn); }
    const force = span(t, land, land + 0.08) * (1 - span(t, life - 0.6, life));
    floor.position.set(at.x, 0.09, at.z); floor.scale.setScalar(13); dye(floor, 0xff5a2a); set(floor, { time: out(span(t, land, land + 0.35)) * 1.05, force: 1.7 * force });
    beam.position.set(at.x, 0, at.z); dye(beam, 0xff8a3a); set(beam, { force: 0.9 * force });
    spread(ring, at, t, land, 0.7, 10, 0xffb060, 1.2);
    throwing(dots, at, t - land, tall, 0xff8a3a, 1.5);
    shine(beat, 0, at.clone().setY(4), 0xff8040, 300 * force);
  } };
}

/** 北抜き: 北の牌のまわりに、氷の柱が生えて、雪が舞う */
function kita(): Moment {
  const props = new Group();
  const ice = crowd(new ConeGeometry(0.34, 1, 6).translate(0, 0.5, 0), Object.assign(solid(0x9fdcff, 0.5, 0.15), { transparent: true, opacity: 0.82 }), 16);
  const snow = sparks(190, 'float q = fract(seed.x + time * 0.5); float a = seed.y * 6.2832 + time * 1.3; p = vec3(cos(a) * (1.0 + seed.z * 4.0), (1.0 - q) * 6.0, sin(a) * (1.0 + seed.z * 4.0)); glow = sin(q * 3.1416);', 0.28);
  const spot = halo();
  props.add(ice.mesh, snow, spot);
  return { props, still: 0.5, draw(beat) {
    const { t, life, marks, tiles, goal, tall, still } = beat;
    const at = middle(beat);
    const force = glowing(t, life, 0.15, 0.45);
    for (const i of marks) if (!still) { const p = both(span(t, 0, 0.45)); tiles[i]!.at.copy(goal[i]!.at).add(v(0, Math.sin(p * Math.PI) * 3.4, 0)); tiles[i]!.turn.copy(around(UP, p * TURN)).multiply(goal[i]!.turn); }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TURN + dice(i) * 0.3;
      const r = 1.35 + dice(i + 20) * 0.9;
      const big = Math.max(0.001, out(span(t, 0.3 + dice(i + 5) * 0.15, 0.55 + dice(i + 5) * 0.15)) * (1 - both(span(t, life - 0.4, life))));
      ice.place(i, v(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r), bend(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42), new Vector3(big, big * (1.1 + dice(i + 40) * 1.9), big));
    }
    ice.done();
    snow.position.set(at.x, 0, at.z); dye(snow, 0xd8f4ff); set(snow, { time: t, force: 1.1 * force, tall });
    glow(spot, beat, at.clone().setY(0.8), 8, 0x4ab8ff, 0.5 * force);
    shine(beat, 0, at.clone().setY(4), 0x8ad4ff, 140 * force);
  } };
}

// ---- 場 ----

/** 新しいドラ: 表示牌が跳ねて、くるりと返る。金の光が、扇のように広がる */
function dora(): Moment {
  const props = new Group();
  const fan = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x); float ray = pow(0.5 + 0.5 * sin(a * 11.0 + time * 1.2), 3.0) + pow(0.5 + 0.5 * sin(a * 7.0 - time), 4.0) * 0.6; gl_FragColor = vec4(mix(color, vec3(1.0), 0.25), ray * pow(max(0.0, 1.0 - r), 1.5) * force);'));
  const rain = sparks(150, 'float q = fract(seed.x + time * 0.8); float a = seed.y * 6.2832; p = vec3(cos(a) * seed.z * 2.6, 4.6 * (1.0 - q), sin(a) * seed.z * 2.6); glow = sin(q * 3.1416);', 0.26);
  const ring = wave();
  props.add(fan, rain, ring);
  return { props, still: 0.45, draw(beat) {
    const { t, life, marks, tiles, goal, tall, still, home } = beat;
    const at = middle(beat);
    const p = both(span(t, 0, 0.6));
    for (const i of marks) if (!still) { tiles[i]!.at.copy(goal[i]!.at).add(v(0, Math.sin(p * Math.PI) * 3.6, 0)); tiles[i]!.turn.copy(goal[i]!.turn).multiply(bend(0, Math.PI * (1 - p), 0)); tiles[i]!.size = 1 + Math.sin(p * Math.PI) * 0.5; }
    const force = span(t, 0.2, 0.55) * (1 - span(t, life - 0.45, life));
    fan.position.copy(at).setY(1.2); fan.quaternion.copy(home.quaternion); fan.scale.setScalar(13); dye(fan, 0xff9420); set(fan, { time: t, force: 0.85 * force });
    rain.position.copy(at); dye(rain, 0xffb850); set(rain, { time: t, force, tall });
    spread(ring, at, t, 0.58, 0.6, 6, 0xffa030);
    shine(beat, 0, at.clone().setY(4), 0xff9a40, 150 * force);
  } };
}

/** 局の始まり: 光が、山に沿って卓を 1 周する。通ったところの牌が、波のように跳ねる */
function dawn(): Moment {
  const props = new Group();
  const tail = Array.from({ length: 9 }, halo);
  const dots = sparks(120, 'float a = time * 6.2832 - seed.x * 1.5; float s = max(abs(cos(a)), abs(sin(a))); p = vec3(cos(a), 0.0, sin(a)) / s * 8.0 + vec3(0.0, 1.0 + seed.y * 2.4 * seed.x, 0.0); glow = 1.0 - seed.x;', 0.3);
  props.add(...tail, dots);
  return { props, still: 0.5, draw(beat) {
    const { t, life, flock, tiles, tall, still } = beat;
    const run = both(span(t, 0, life - 0.1)) * 1.12;
    const force = glowing(t, life, 0.1, 0.25);
    const on = (turned: number) => { const a = turned * TURN; const s = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return v((Math.cos(a) / s) * 8, 1.1, (Math.sin(a) / s) * 8); };
    for (const [i, one] of tail.entries()) glow(one, beat, on(run - i * 0.013), 5.4 - i * 0.45, 0xffa850, force * (0.75 - i * 0.07));
    dots.position.set(0, 0, 0); dye(dots, 0xffe9b0); set(dots, { time: run, force: 1.1 * force, tall });
    if (!still) for (const i of flock) {
      const { at } = tiles[i]!;
      const place = (Math.atan2(at.z, at.x) / TURN + 1) % 1;
      const behind = run - place;
      if (behind > 0 && behind < 0.13) at.y += Math.sin((behind / 0.13) * Math.PI) * 0.9;
    }
    shine(beat, 0, on(run).setY(3), 0xffa050, 120 * force);
  } };
}

/** 聴牌: 自分の手牌の上を、光の粒が 1 回だけ渡る。自分の画面にしか出ない */
function near(): Moment {
  const props = new Group();
  const spot = halo();
  const core = halo();
  props.add(spot, core);
  return { props, still: 0.5, draw(beat) {
    const { t, life, tiles, goal, flock, home, still } = beat;
    if (!flock.length) return;
    const up = v(0, 1, 0).applyQuaternion(home.quaternion);
    const q = both(span(t, 0.05, life - 0.1)) * (flock.length + 1) - 1;
    const force = glowing(t, life, 0.2, 0.3);
    const [low, high] = [clamp(Math.floor(q), 0, flock.length - 1), clamp(Math.floor(q) + 1, 0, flock.length - 1)];
    const at = goal[flock[low]!]!.at.clone().lerp(goal[flock[high]!]!.at, clamp(q - low));
    const { size } = goal[flock[0]!]!;
    at.addScaledVector(up, size * 0.95);
    glow(spot, beat, at, size * 3.4, 0x6fe0ff, 0.6 * force);
    glow(core, beat, at, size * 0.8, 0xffffff, 1.1 * force);
    if (!still) for (const [k, i] of flock.entries()) { const d = Math.abs(k - q); if (d < 1.6) tiles[i]!.at.addScaledVector(up, size * 0.14 * Math.cos((d / 1.6) * (Math.PI / 2)) * force); }
  } };
}

// ---- 立直、放銃 ----

/** 立直: 光る棒が、天から降って、卓に刺さるように落ちる。2 人めは稲妻、3 人めからは炎の輪が加わる */
function reach(): Moment {
  const props = new Group();
  const stick = new Group();
  const body = new Mesh(new BoxGeometry(3.6, 0.2, 0.36), solid(0xffffff, 0.35, 0.3));
  const dot = new Mesh(new BoxGeometry(0.3, 0.03, 0.26), solid(0xd42a1e, 0.6));
  dot.position.y = 0.11;
  stick.add(body, dot);
  const beam = pillar(1.9, 19);
  const line = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), light('float d = abs(at.y - 0.5) * 2.0; float e = at.x * (1.0 - at.x) * 4.0; gl_FragColor = vec4(mix(color, vec3(1.0), pow(1.0 - d, 5.0)), pow(1.0 - d, 1.8) * e * force);'));
  const rings = [wave(), wave()];
  const floor = cracks();
  const dots = splash(300, 9, 8, 0.36);
  const bolts = [bolt(0xffffff), bolt(0xffffff)];
  const fire = sparks(520, 'float q = fract(seed.x + time * (0.7 + seed.y * 0.5)); float a = seed.z * 6.2832; float r = 10.6 - q * 0.8; p = vec3(cos(a) * r, q * 4.2, sin(a) * r); glow = (1.0 - q) * smoothstep(0.0, 0.1, q);', 0.55);
  props.add(stick, beam, line, ...rings, floor, dots, fire, ...bolts.map(({ mesh }) => mesh));
  return { props, still: 0.4, draw(beat) {
    const { t, life, way, n, color, tall, room, still } = beat;
    const land = 0.42;
    const force = span(t, land, land + 0.08) * (1 - both(span(t, life - 0.7, life)));
    const at = v(0, 0.1, 2.85).applyQuaternion(way);
    const fall = still ? 1 : span(t, 0.08, land) ** 2;
    const lie = still ? 1 : both(span(t, land, land + 0.28));
    stick.position.copy(at).add(v(0, (1 - fall) * 10 + Math.sin(lie * Math.PI) * 1.1 + (1 - lie) * 1.7, 0));
    stick.quaternion.copy(way).multiply(bend(0, 0, (1 - lie) * (Math.PI / 2)));
    stick.scale.setScalar(t < 0.08 && !still ? 0.0001 : mix(1.7, 1, lie));
    room(mix(1, 0.34, span(t, 0, 0.35) * (1 - both(span(t, life - 0.6, life)))));
    beam.position.copy(at); dye(beam, color); set(beam, { force: 1.15 * force });
    line.position.copy(at).setY(0.14); line.quaternion.copy(way); line.scale.set(3.6 + out(span(t, land, land + 0.4)) * 20, 1, 1.3); dye(line, color); set(line, { force: 1.2 * force });
    for (const [i, ring] of rings.entries()) spread(ring, at, t, land + i * 0.16, 0.9, 15, color, 1.3);
    floor.position.set(at.x, 0.09, at.z); floor.scale.setScalar(15); dye(floor, color); set(floor, { time: out(span(t, land, land + 0.35)) * 1.05, force: 1.5 * force });
    throwing(dots, at, t - land, tall, color, 1.5);
    for (const [i, one] of bolts.entries()) {
      one.skin.emissive.set(color).lerp(one.skin.color, 0.35);
      const born = land + i * 0.13;
      one.draw(v((i ? 1 : -1) * 6.5, 0, 2.85).applyQuaternion(way), 7 + i * 31, n > 1 && t > born ? 1 - span(t, born, born + 0.55) : 0);
    }
    dye(fire, 0xff7a2a); set(fire, { time: t, force: n > 2 ? force : 0, tall });
    shine(beat, 0, at.clone().setY(5), color, 420 * force);
    shine(beat, 1, v(0, 7, 0), n > 2 ? 0xff7a30 : color, (n > 1 ? 180 : 60) * force);
  } };
}

/** 立直した人が引く: その席の前だけが、静かに光る */
function tense(): Moment {
  const props = new Group();
  const ring = wave();
  const spot = halo();
  props.add(ring, spot);
  return { props, still: 0.4, draw(beat) {
    const { t, life, way, color } = beat;
    const at = v(0, 0.1, 2.85).applyQuaternion(way);
    const force = Math.sin(span(t, 0, life) * Math.PI);
    spread(ring, at, t, 0, life, 5, color, 0.8);
    glow(spot, beat, at.clone().setY(0.6), 7, color, 0.4 * force);
    shine(beat, 0, at.clone().setY(3), color, 70 * force);
  } };
}

/** 放銃: 切った牌に、赤い稲妻が落ちる。牌が卓に沈んで、ひびが走る */
function shot(): Moment {
  const props = new Group();
  const bolts = [bolt(0xff6a5a), bolt(0xff2a2a)];
  const floor = cracks();
  const dots = splash(220, 6, 6, 0.34);
  const ring = wave();
  const spot = halo();
  props.add(floor, dots, ring, spot, ...bolts.map(({ mesh }) => mesh));
  return { props, still: 0.45, draw(beat) {
    const { t, life, marks, tiles, goal, tall, room, still } = beat;
    const at = middle(beat).setY(0.1);
    const hit = 0.1;
    const force = span(t, hit, hit + 0.06) * (1 - both(span(t, life - 0.35, life)));
    room(mix(1, 0.24, span(t, 0, 0.12) * (1 - both(span(t, life - 0.35, life)))));
    for (const [i, one] of bolts.entries()) one.draw(at, 90 + i * 17, t > hit ? 1 - span(t, hit + 0.1 + i * 0.1, hit + 0.55 + i * 0.1) : 0);
    if (!still) for (const i of marks) { const p = out(span(t, hit, hit + 0.15)) * (1 - both(span(t, life - 0.3, life))); tiles[i]!.at.copy(goal[i]!.at).add(v(0, -0.24 * p, 0)); tiles[i]!.turn.copy(goal[i]!.turn).multiply(bend(0.2 * p, 0.24 * p, 0)); }
    floor.position.set(at.x, 0.09, at.z); floor.scale.setScalar(12); dye(floor, 0xff2a1c); set(floor, { time: out(span(t, hit, hit + 0.3)) * 1.05, force: 1.9 * force });
    throwing(dots, at, t - hit, tall, 0xff5a3a, 1.4);
    spread(ring, at, t, hit, 0.7, 11, 0xff3a2a, 1.2);
    glow(spot, beat, at.clone().setY(0.9), 9, 0xff2a1c, 0.6 * force);
    shine(beat, 0, at.clone().setY(4), 0xff3020, 320 * force);
  } };
}

// ---- 流局 ----

/** 流局: 日が暮れて、砂時計の砂のように、光の砂が卓の真ん中に積もる。河の牌が、外から順に裏返って眠る */
function sunset(): Moment {
  const props = new Group();
  const sand = sparks(620, 'float q = fract(seed.x + time * (0.55 + seed.y * 0.2)); float a = seed.z * 6.2832; float r = q < 0.7 ? 0.25 * seed.w : (q - 0.7) / 0.3 * 2.6 * seed.w; p = vec3(cos(a) * r, q < 0.7 ? 15.0 * (1.0 - q / 0.7) + 1.1 : 1.1 * (1.0 - (q - 0.7) / 0.3), sin(a) * r); glow = 0.9 * (1.0 - smoothstep(0.9, 1.0, q));', 0.24);
  const hill = new Mesh(new ConeGeometry(2.9, 1.25, 40).translate(0, 0.62, 0), solid(0xd8a24a, 0.3, 1));
  props.add(sand, hill);
  return { props, still: 0.6, draw(beat) {
    const { t, life, flock, tiles, goal, tall, room, still } = beat;
    const leave = 1 - both(span(t, life - 0.35, life));
    room(mix(1, 0.3, both(span(t, 0, 0.6)) * leave));
    dye(sand, 0xffc86a); set(sand, { time: t + 0.4, force: span(t, 0, 0.25) * leave, tall });
    const grown = Math.max(0.001, out(span(t, 0.2, life - 0.3)) * leave);
    hill.scale.set(grown, grown, grown);
    if (!still) for (const i of flock) {
      const far = Math.hypot(goal[i]!.at.x, goal[i]!.at.z);
      const p = both(span(t, 0.75 - far * 0.07, 1.1 - far * 0.07)) * leave;
      tiles[i]!.at.y += Math.sin(p * Math.PI) * 0.8;
      tiles[i]!.turn.multiply(bend(0, p * Math.PI, 0));
    }
    shine(beat, 0, v(0, 6, 3), 0xff9a40, 210 * span(t, 0, 0.5) * leave);
  } };
}

/** 途中流局: 風が吹いて、河の牌が渦になって舞い上がる。また、元の場所に落ちる */
function gust(): Moment {
  const props = new Group();
  const wind = sparks(560, 'float q = fract(seed.x + time * 0.9); float a = seed.y * 6.2832 + q * 5.0 + time * 2.0; float r = 2.0 + seed.z * 9.0; p = vec3(cos(a) * r, 0.3 + q * 7.0 * seed.w, sin(a) * r); glow = sin(q * 3.1416) * 0.9;', 0.24);
  const ring = wave();
  props.add(wind, ring);
  return { props, still: 0.5, draw(beat) {
    const { t, life, flock, tiles, tall, room, still } = beat;
    const force = glowing(t, life, 0.15, 0.4);
    room(mix(1, 0.55, force));
    dye(wind, 0xa8f0ff); set(wind, { time: t, force, tall });
    spread(ring, v(0, 0, 0), t, 0, 0.9, 13, 0x7ad8ff, 0.9);
    if (!still) for (const i of flock) {
      const p = both(span(t, 0.05 + dice(i) * 0.2, life - 0.2 - dice(i + 9) * 0.15));
      const high = Math.sin(p * Math.PI);
      tiles[i]!.at.applyAxisAngle(UP, high * 0.9).add(v(0, high * (2 + dice(i + 3) * 4), 0));
      tiles[i]!.turn.premultiply(around(UP, p * TURN)).multiply(bend(high * 1.5 * (dice(i + 6) - 0.5), 0, 0));
    }
    shine(beat, 0, v(0, 7, 2), 0x8ae0ff, 180 * force);
  } };
}

/** 流し満貫: 河が、本物の川になる。水が流れて、牌が舟のように揺られる */
function stream(): Moment {
  const props = new Group();
  const water = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), light('vec2 p = vec2(at.x * 9.0 - time * 3.0, at.y * 3.0); float n = noise(p) * 0.6 + noise(p * 2.7 + 3.0) * 0.4; float foam = smoothstep(0.58, 0.72, n); float side = smoothstep(0.0, 0.18, at.y) * smoothstep(0.0, 0.18, 1.0 - at.y); float e = smoothstep(0.0, 0.12, at.x) * smoothstep(0.0, 0.12, 1.0 - at.x); gl_FragColor = vec4(mix(color * (0.5 + n * 0.6), vec3(1.0), foam * 0.7), side * e * (0.55 + foam * 0.5) * force);'));
  const dots = sparks(260, 'float q = fract(seed.x + time * 0.45); p = vec3((q - 0.5) * 24.0, 0.5 + abs(sin(q * 20.0 + seed.y * 9.0)) * 1.3 * seed.w, (seed.z - 0.5) * 5.4); glow = sin(q * 3.1416);', 0.26);
  props.add(water, dots);
  return { props, still: 0.5, draw(beat) {
    const { t, life, flock, tiles, way, tall, room, still } = beat;
    const force = glowing(t, life, 0.25, 0.4);
    const at = v(0, 0.95, 5.3).applyQuaternion(way);
    room(mix(1, 0.5, force));
    water.position.copy(at); water.quaternion.copy(way); water.scale.set(25, 1, 6); dye(water, 0x2a9cff); set(water, { time: t, force: 1.1 * force });
    dots.position.copy(at); dots.quaternion.copy(way); dye(dots, 0xbfeaff); set(dots, { time: t, force, tall });
    const back = way.clone().invert();
    if (!still) for (const i of flock) {
      const { x } = tiles[i]!.at.clone().applyQuaternion(back);
      const beat2 = Math.sin(t * 4.5 - x * 0.9);
      tiles[i]!.at.y += (0.75 + beat2 * 0.35) * force;
      tiles[i]!.turn.premultiply(around(v(0, 0, 1).applyQuaternion(way), Math.cos(t * 4.5 - x * 0.9) * 0.22 * force));
    }
    shine(beat, 0, at.clone().setY(5), 0x6ac8ff, 230 * force);
  } };
}

/** 長さ（秒）。対局を止めないので、次に進んでも、消えるまで流れる */
export const MOMENTS = { ポン: 1.1, チー: 1.1, カン: 1.6, 北: 1.3, ドラ: 1.4, 開局: 1, 聴牌: 1.1, 立直: 2.3, 待つ: 0.55, 放銃: 1.05, 流局: 1.7, 途中流局: 1.4, 流し満貫: 1.9 } as const;
export type MomentName = keyof typeof MOMENTS;
export const moments = (): Record<MomentName, Moment> => ({ ポン: pon(), チー: chi(), カン: kan(), 北: kita(), ドラ: dora(), 開局: dawn(), 聴牌: near(), 立直: reach(), 待つ: tense(), 放銃: shot(), 流局: sunset(), 途中流局: gust(), 流し満貫: stream() });
