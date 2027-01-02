// 卓の中で起きる演出。平らな絵は重ねず、本物の牌、光、カメラを動かす。
// どれも、始まってからの秒数だけで決まる。途中で飛ばしても、牌は元の場所に戻る。中のほかの、あがり牌の演出は prizes.ts にある。
import { Color, CylinderGeometry, Euler, Group, Mesh, PlaneGeometry, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { prizes } from './prizes.ts';
import { AHEAD, TURN, UP, around, bend, both, clamp, clear, dice, dye, facing, halo, light, look, loose, mix, out, part, rest, set, span, sparks, wave, type Act } from './props.ts';

export type { Pose } from './props.ts';

// ---- 確定。卓じゅうの牌が舞い上がって、あがり牌のまわりに集まる ----

/** 舞う牌の行き先。手の高さで、形が違う。home は元の場所、age は舞い始めてからの秒数 */
type Shape = (i: number, home: Vector3, age: number, center: Vector3, eye: PerspectiveCamera) => { at: Vector3; turn: Quaternion };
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
    won.turn.slerp(facing(eye, won.at).multiply(around(UP, spin)), up);
    won.size = mix(won.size, 3.1, up);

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
    // 寄るのは 1 回だけ。鼓動は、灯りと、卓を走る輪で見せて、画面も牌も脈打たせない
    look(cast, center, 0.3 - 0.3 * both(span(t, 0, cue || life)), 0.38, mix(19, 12.5, both(span(t, 0, cue || life))), near, leave);
    clear(cast, here);
    room(mix(0.34, 0.2, drawn) * here + leave);
    const won = tiles[hero]!;
    won.held = false;
    won.at.lerp(center, near);
    won.turn.slerp(facing(eye, won.at), near);
    won.size = mix(won.size, 3, near);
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
    clear(cast, 1 - leave);
    room(mix(mix(1, 0.3, both(span(t, 0, 0.35))), 1, leave));

    won.held = false;
    const kick = since > 0 ? Math.exp(-since * 5) * 1.1 : 0;
    won.at.lerp(muzzle, still ? 1 : set0);
    won.at.addScaledVector(way, -kick);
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
    const thick = on * (0.9 + strong * 0.5);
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
    ball.scale.setScalar(since > 0 ? 6.5 * on + 1 : 1 + charge ** 2 * 3.6);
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
/** 何番目の玉が、何回めに、どこで開くか。絵の部品（GPU）の中の式と、同じ */
const spotOf = (k: number, turn: number) => [(k * 0.37 + turn * 0.618) % 1, (k * 0.53 + turn * 0.414) % 1] as const;
function fireworks(): Act {
  const props = new Group();
  const skies = Object.entries(BLOOMS).map(([tier, bloom]) => {
    const sky = sparks(1100, `float k = floor(seed.x * ${SHELLS}.0); float clock = time / ${LOOP.toFixed(1)} - k / ${SHELLS}.0; float turn = floor(clock); float q = fract(clock);
      vec2 along = fract(vec2(k * 0.37 + turn * 0.618, k * 0.53 + turn * 0.414)); vec3 top = vec3((along.x - 0.5) * 19.0, 8.5 + along.y * 4.5, -5.0 - along.y * 6.0);
      hue = along.x + seed.w * 0.14;
      if (q < 0.25) { float u = q / 0.25; p = vec3(top.x, top.y * (1.0 - (1.0 - u) * (1.0 - u)) - seed.y * 1.6 * (1.0 - u), top.z); glow = step(seed.z, 0.04); }
      else { float b = (q - 0.25) / 0.75; float grow = 1.0 - pow(1.0 - b, 3.0); float a = seed.y * 6.2832; float u = seed.z * 2.0 - 1.0; vec3 ball = vec3(cos(a) * sqrt(1.0 - u * u), u, sin(a) * sqrt(1.0 - u * u)) * (0.82 + seed.w * 0.18);
        glow = pow(1.0 - b, 1.4); ${bloom} p += top; p.y -= b * b * 1.6; }
      glow *= step(0.0, clock) * 1.7;`, 0.62);
    props.add(sky);
    return { tier: Number(tier), sky };
  });
  const color = new Color();
  return { props, still: 0.3, draw(cast) {
    const { t, life, tier, tiles, home, lights, still, room, tall } = cast;
    const leave = both(span(t, life - 0.6, life));
    const here = 1 - leave;
    look(cast, new Vector3(0, 5.4, -2), still ? 0 : mix(-0.3, 0.3, t / life), 0.24, 31, both(span(t, 0, 0.9)), leave);
    clear(cast, both(span(t, 0, 0.5)) * here);
    room(mix(1, 0.42, both(span(t, 0, 0.5)) * here));
    const size = clamp(home.aspect / 0.9, 0.55);
    for (const one of skies) { one.sky.visible = one.tier === clamp(tier, 1, 6); one.sky.scale.setScalar(size); set(one.sky, { time: t, force: here, tall, party: 1 }); }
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

/** 卓の中で流せる演出。種類ごとに 1 つだけ作って、使い回す */
export const acts = () => ({ 確定: soar(), ため: swell(), 中: beam(), 花火: fireworks(), ...prizes() });
export type ActName = keyof ReturnType<typeof acts>;
/** 流し方。時間は秒。speed は進む速さ */
export interface Play { hero: number; tier: number; life: number; cue: number; beats?: number; hold?: boolean; speed?: () => number }
