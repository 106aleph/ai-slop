// 卓の中で起きる演出。平らな絵は重ねず、本物の牌、光、カメラを動かす。
// どれも、始まってからの秒数だけで決まる。途中で飛ばしても、牌は元の場所に戻る。中のほかの、あがり牌の演出は prizes.ts、点数の名前の演出は ranks.ts、役満の演出は legends.ts にある。
import { CylinderGeometry, Euler, Group, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { legends } from './legends.ts';
import { prizes } from './prizes.ts';
import { ranks } from './ranks.ts';
import { TURN, UP, both, clamp, clear, dice, dye, halo, light, look, mix, out, part, rest, set, span, sparks, wave, type Act, SIZE } from './props.ts';

export type { Pose } from './props.ts';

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
    won.size = mix(won.size, SIZE, set0);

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

/** 卓の中で流せる演出。種類ごとに 1 つだけ作って、使い回す */
export const acts = () => ({ 中: beam(), ...prizes(), ...ranks(), ...legends() });
export type ActName = keyof ReturnType<typeof acts>;
/** 流し方。時間は秒。speed は進む速さ */
export interface Play { hero: number; tier: number; life: number; cue: number; beats?: number; hand?: readonly number[]; hold?: boolean; speed?: () => number }
