// あがりの前ぶれと、同時のロン。先バレ、満貫などの確定、ダブロン、三家和。
// 先バレは、あがれる牌に向けて起きる。何であがれるのかが、分かるように。字は出さない。
import {
  CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, Group, type Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry, Mesh as Shape, type ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, BoxGeometry,
} from 'three';
import { bend, both, clamp, crowd, dice, dye, facing, halo, light, mix, out, set, span, sparks, TURN, wave } from './props.ts';
import { glow, glowing, shine, splash, spread, throwing, type Beat, type Moment } from './kit.ts';
import { solid, v } from './stage.ts';

// ---- 先バレ ----

/** あがれる牌を真ん中にした、小さな舞台。手牌なら、画面に向けて起こす。牌の幅が 1 になる */
function around({ marks, goal, home }: Beat, frame: Group) {
  const pose = goal[marks[0] ?? -1];
  if (!pose?.size) { frame.position.set(0, 1, 0); return; }
  frame.position.copy(pose.at);
  frame.quaternion.identity();
  if (pose.held) frame.quaternion.copy(home.quaternion).multiply(bend(Math.PI / 2, 0, 0));
  // 卓の牌は遠いので、ひとまわり大きくして、見つけやすくする
  frame.scale.setScalar(pose.size * (pose.held ? 1 : 1.5));
}
const facingIn = (frame: Group, mesh: Mesh, { home }: Beat) => mesh.quaternion.copy(frame.quaternion.clone().invert().multiply(home.quaternion));
/** 牌のまわりの灯り。手牌は画面に近いので、灯りは当てない */
const warm = (beat: Beat, color: number, force: number) => { const pose = beat.goal[beat.marks[0] ?? -1]; if (pose && !pose.held) shine(beat, 0, pose.at.clone().add(v(0, 4, 1)), color, force); };
const ink = (mesh: Mesh) => { const skin = mesh.material as ShaderMaterial; skin.blending = NormalBlending; return mesh; };

/** 赤い糸が、遠くから伸びてきて、あがれる牌を 2 回巻く */
function thread(): Moment {
  const props = new Group();
  const points = [v(-13, 3, -7), v(-9, 4.4, -3), v(-5, 2.2, -4.5), v(-2.4, 1.6, -1.2), ...Array.from({ length: 17 }, (_, i) => { const a = Math.PI * 1.1 - (i / 16) * TURN * 2; return v(Math.cos(a) * 1.05, 0.95 - i * 0.03, Math.sin(a) * 1.25); })];
  const line = ink(new Shape(new TubeGeometry(new CatmullRomCurve3(points), 240, 0.085, 8), light('float on = step(at.x, time); float tip = smoothstep(time - 0.06, time, at.x); gl_FragColor = vec4(mix(color, vec3(1.0, 0.85, 0.7), max(tip, pow(abs(dot(side, see)), 6.0) * 0.6)), on * force);')));
  const spot = halo();
  props.add(line, spot);
  return { props, still: 0.7, draw(beat) {
    const { t, life } = beat;
    around(beat, props);
    const force = glowing(t, life, 0.08, 0.3);
    dye(line, 0xff1f3d); set(line, { time: both(span(t, 0, life * 0.62)) * 1.01, force });
    const tied = span(t, life * 0.5, life * 0.65);
    spot.position.set(0, 0.7, 0); facingIn(props, spot, beat); spot.scale.setScalar(5); dye(spot, 0xff3a5a); set(spot, { force: 0.7 * tied * force });
    warm(beat, 0xff5a70, 110 * tied * force);
  } };
}

/** 蛍が、卓のあちこちから集まって、あがれる牌のまわりを回る */
function fireflies(): Moment {
  const props = new Group();
  const bugs = sparks(70, 'float q = clamp(time * 1.5 - seed.x * 0.5, 0.0, 1.0); q = q * q * (3.0 - 2.0 * q); float a = seed.y * 6.2832 + time * (1.2 + seed.w); float r = mix(9.0 + seed.z * 4.0, 1.1 + seed.z * 0.7, q); p = vec3(cos(a) * r, 0.9 + seed.w * 1.2 + sin(time * 2.0 + seed.x * 20.0) * 0.3, sin(a) * r); glow = 0.55 + 0.45 * sin(time * 3.0 + seed.z * 30.0);', 0.5);
  const spot = halo();
  props.add(bugs, spot);
  return { props, still: 0.7, draw(beat) {
    const { t, life, tall } = beat;
    around(beat, props);
    const force = glowing(t, life, 0.15, 0.3);
    // 粒の大きさは、舞台の大きさに合わせる
    dye(bugs, 0xd6ff5a); set(bugs, { time: t, force: 1.3 * force, tall: tall * props.scale.x });
    spot.position.set(0, 0.8, 0); facingIn(props, spot, beat); spot.scale.setScalar(4.6); dye(spot, 0xb8ff4a); set(spot, { force: 0.55 * span(t, 0.5, 0.9) * force });
    warm(beat, 0xc8ff70, 90 * span(t, 0.5, 0.9) * force);
  } };
}

/** 流れ星が 1 つ落ちて、あがれる牌に当たる */
function meteor(): Moment {
  const props = new Group();
  const head = halo();
  const tail = Array.from({ length: 12 }, halo);
  const ring = wave();
  const dots = splash(130, 4, 3.5, 0.26);
  props.add(head, ...tail, ring, dots);
  return { props, still: 0.34, draw(beat) {
    const { t, life, tall } = beat;
    around(beat, props);
    const land = 0.46;
    const on = (q: number) => v(10, 9, -9).lerp(v(0, 0.7, 0), clamp(q) ** 1.6);
    const q = span(t, 0.02, land);
    const left = 1 - span(t, land, land + 0.5);
    for (const [i, one] of [head, ...tail].entries()) { one.position.copy(on(q - i * 0.035)); facingIn(props, one, beat); one.scale.setScalar(i ? 2.4 - i * 0.16 : 3.4 + span(t, land, land + 0.1) * 3); dye(one, i ? 0x6ab8ff : 0xe8f4ff); set(one, { force: (i ? 0.5 - i * 0.035 : 1.2) * left * (q - i * 0.035 > 0 ? 1 : 0) }); }
    spread(ring, v(0, 0, 0), t, land, 0.6, 5, 0x9ad4ff, 1.2);
    throwing(dots, v(0, 0.5, 0), t - land, tall * props.scale.x, 0xbfe4ff, 1.4);
    warm(beat, 0x9ad4ff, 200 * span(t, land, land + 0.06) * (1 - both(span(t, land + 0.1, life))));
  } };
}

/** 蝶が 7 匹、ひらひらと来て、あがれる牌に止まる */
function butterfly(): Moment {
  const props = new Group();
  const shape = 'vec2 p = vec2(at.x, at.y - 0.5); float top = 1.0 - smoothstep(0.9, 1.0, length((p - vec2(0.46, 0.17)) / vec2(0.48, 0.3))); float low = 1.0 - smoothstep(0.9, 1.0, length((p - vec2(0.33, -0.2)) / vec2(0.34, 0.25))); float a = max(top, low); float vein = smoothstep(0.35, 0.5, abs(fract(atan(p.y, p.x) * 3.0) - 0.5)); gl_FragColor = vec4(mix(color, vec3(0.06, 0.02, 0.2), smoothstep(0.55, 0.85, at.x) * 0.75 + vein * 0.25), a * force);';
  const flock = Array.from({ length: 7 }, () => { const one = new Group(); const wings = [1, -1].map((side) => { const wing = ink(new Shape(new PlaneGeometry(1, 1.3).translate(0.5, 0, 0).rotateX(-Math.PI / 2), light(shape))); const hinge = new Group(); hinge.scale.x = side; hinge.add(wing); one.add(hinge); return { wing, hinge }; }); return { one, wings }; });
  const dust = sparks(90, 'float q = fract(seed.x + time * 0.7); float a = seed.y * 6.2832; float r = 1.0 + seed.z * 2.5; p = vec3(cos(a) * r, 2.6 * (1.0 - q), sin(a) * r); glow = sin(q * 3.1416);', 0.2);
  props.add(...flock.map(({ one }) => one), dust);
  return { props, still: 0.75, draw(beat) {
    const { t, life, tall } = beat;
    around(beat, props);
    const force = glowing(t, life, 0.1, 0.3);
    for (const [i, { one, wings }] of flock.entries()) {
      const p = both(span(t, i * 0.05, 0.75 + i * 0.05));
      const a = (i / 7) * TURN + (1 - p) * 2.4;
      const r = mix(11, 1.3, p);
      one.position.set(Math.cos(a) * r, 0.95 + (1 - p) * 3 + Math.sin(t * 7 + i * 2) * 0.35 * (1 - p), Math.sin(a) * r * 1.15);
      one.rotation.y = -a - Math.PI / 2 + p * 1.2;
      one.scale.setScalar(mix(1.5, 0.85, p));
      // 止まるにつれて、はばたきが静かになる
      const open = mix(0.75 * Math.sin(t * 15 + i), 0.45, both(span(p, 0.75, 1)));
      for (const { wing, hinge } of wings) { hinge.rotation.z = open * hinge.scale.x; dye(wing, [0x6fd0ff, 0xb28aff, 0xff9ad8][i % 3]!); set(wing, { force }); }
    }
    dye(dust, 0xcdb8ff); set(dust, { time: t, force: 0.9 * span(t, 0.4, 0.8) * force, tall: tall * props.scale.x });
    warm(beat, 0xb8a0ff, 100 * span(t, 0.4, 0.8) * force);
  } };
}

/** 霜が、あがれる牌から広がって、氷の花が咲く */
function frost(): Moment {
  const props = new Group();
  const sheet = new Shape(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), light('vec2 p = at - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x) / 6.2832 * 6.0; float way = abs(fract(a) - 0.5) * r; float arm = 1.0 - smoothstep(0.0, 0.035, way); float twig = (1.0 - smoothstep(0.0, 0.05, abs(fract((r - way * 1.7) * 7.0) - 0.5) * 0.3)) * step(way, 0.28 * r + 0.02); float grain = noise(p * 60.0) * 0.35; float on = smoothstep(time, time - 0.12, r); gl_FragColor = vec4(mix(color, vec3(1.0), arm), (arm + twig * 0.7 + grain) * on * (1.0 - r * 0.75) * force);'));
  const ice = crowd(new ConeGeometry(0.16, 1, 5).translate(0, 0.5, 0), Object.assign(solid(0xbfe8ff, 0.6, 0.15), { transparent: true, opacity: 0.85 }), 12);
  const spot = halo();
  props.add(sheet, ice.mesh, spot);
  return { props, still: 0.7, draw(beat) {
    const { t, life } = beat;
    around(beat, props);
    const force = glowing(t, life, 0.1, 0.3);
    const p = out(span(t, 0, 0.75));
    sheet.position.set(0, -0.28, 0); sheet.scale.setScalar(9); dye(sheet, 0x9adcff); set(sheet, { time: p * 1.1, force: 1.3 * force });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TURN; const big = Math.max(0.001, out(span(t, 0.35 + dice(i) * 0.2, 0.7 + dice(i) * 0.2)) * (1 - both(span(t, life - 0.25, life)))); ice.place(i, v(Math.cos(a) * 1.05, -0.3, Math.sin(a) * 1.25), bend(Math.sin(a) * 0.75, 0, -Math.cos(a) * 0.75), new Vector3(big, big * (0.8 + dice(i + 9) * 0.9), big)); }
    ice.done();
    spot.position.set(0, 0.7, 0); facingIn(props, spot, beat); spot.scale.setScalar(4.5); dye(spot, 0x7ad0ff); set(spot, { force: 0.5 * p * force });
    warm(beat, 0x9adcff, 110 * p * force);
  } };
}

// ---- 満貫などの確定。n は手の高さ。卓の真ん中に、画面を向けて立てる ----

const standing = (frame: Group, { home }: Beat) => { frame.position.set(0, 4, 0); frame.quaternion.copy(home.quaternion); };

/** 提灯が、下から順に上がって、灯がともる。数は、手の高さ */
function lanterns(): Moment {
  const props = new Group();
  const all = Array.from({ length: 6 }, () => {
    const one = new Group();
    const paper = solid(0xd8331f, 0, 0.8);
    const body = new Shape(new SphereGeometry(1.25, 28, 18).scale(1, 1.18, 1), paper);
    const ribs = [-0.8, -0.4, 0, 0.4, 0.8].map((y) => { const rib = new Shape(new TorusGeometry(1.25 * Math.sqrt(1 - (y / 1.475) ** 2) + 0.01, 0.025, 6, 40).rotateX(Math.PI / 2).translate(0, y, 0), solid(0x5a120a)); return rib; });
    const caps = [1.38, -1.38].map((y) => new Shape(new CylinderGeometry(0.55, 0.55, 0.24, 24).translate(0, y, 0), solid(0x1a1410)));
    const shine = halo();
    one.add(body, ...ribs, ...caps, shine);
    return { one, paper, shine };
  });
  props.add(...all.map(({ one }) => one));
  return { props, still: 0.6, draw(beat) {
    const { t, life, n, room } = beat;
    standing(props, beat);
    const leave = both(span(t, life - 0.4, life));
    room(mix(1, 0.4, both(span(t, 0, 0.3)) * (1 - leave)));
    let lit = 0;
    for (const [i, { one, paper, shine: aura }] of all.entries()) {
      one.visible = i < n;
      if (i >= n) continue;
      const p = out(span(t, i * 0.13, 0.5 + i * 0.13));
      const on = span(t, 0.45 + i * 0.13, 0.6 + i * 0.13) * (1 - leave);
      const x = (i - (n - 1) / 2) * 3.3;
      one.position.set(x, mix(-15, 1.6 - x * x * 0.035, p) + leave * 12, 0);
      paper.emissive.set(0xff5a1a); paper.emissiveIntensity = on * 0.85;
      aura.position.z = -1.6; aura.scale.setScalar(8); dye(aura, 0xff7a2a); set(aura, { force: 0.75 * on });
      lit += on;
    }
    shine(beat, 0, v(0, 8, 5), 0xff8a40, 50 * lit);
  } };
}

/** 障子が、左右に開いて、向こうから金の光がさす。高いほど、大きく開く */
function shoji(): Moment {
  const props = new Group();
  const [wide, tall] = [6.2, 9];
  const doors = [-1, 1].map((side) => {
    const door = new Group();
    const paper = new MeshBasicMaterial({ color: 0xfff0cc, side: DoubleSide });
    door.add(new Shape(new PlaneGeometry(wide, tall), paper));
    const wood = solid(0x4a2c18, 0.15, 0.7);
    const bar = (w: number, h: number, x: number, y: number) => door.add(new Shape(new BoxGeometry(w, h, 0.16).translate(x, y, 0.08), wood));
    for (const x of [-wide / 2, wide / 2]) bar(0.34, tall + 0.34, x, 0);
    for (const y of [-tall / 2, tall / 2]) bar(wide + 0.34, 0.34, 0, y);
    for (const k of [1, 2, 3]) bar(0.12, tall, -wide / 2 + (wide / 4) * k, 0);
    for (const k of [1, 2, 3, 4]) bar(wide, 0.12, 0, -tall / 2 + (tall / 5) * k);
    props.add(door);
    return { door, paper, side };
  });
  const gold = new Shape(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float a = atan(p.y, p.x); float ray = 0.55 + 0.45 * sin(a * 16.0 + time * 0.6) * sin(a * 9.0 - time * 0.4); float d = max(abs(p.x), abs(p.y)) * 2.0; gl_FragColor = vec4(mix(color, vec3(1.0, 0.97, 0.8), pow(max(0.0, 1.0 - d), 2.0)), ray * pow(max(0.0, 1.0 - d), 0.9) * force);'));
  const dust = sparks(220, 'float q = fract(seed.x + time * 0.55); p = vec3((seed.y - 0.5) * 11.0 * (1.0 + q), (seed.z - 0.5) * 9.0 * (1.0 + q * 0.6), q * 9.0); glow = sin(q * 3.1416);', 0.3);
  props.add(gold, dust);
  return { props, still: 0.6, draw(beat) {
    const { t, life, n, room, tall: high } = beat;
    standing(props, beat);
    const here = out(span(t, 0, 0.28));
    const leave = both(span(t, life - 0.35, life));
    const open = both(span(t, 0.38, 0.95)) * (0.5 + n * 0.13);
    room(mix(1, 0.35, here * (1 - leave)));
    props.scale.setScalar(Math.max(0.001, 1 - leave));
    for (const { door, paper, side } of doors) { door.position.set(side * (wide / 2 + open * wide), (1 - here) * 16, 0); paper.color.setHex(0xfff0cc).multiplyScalar(0.55 + 0.45 * here); }
    gold.position.z = -0.5; gold.scale.set(Math.max(0.01, open * wide * 2 + 7), 15, 1); dye(gold, 0xffb02a); set(gold, { time: t, force: 1.25 * clamp(open * 2) * (1 - leave) });
    dye(dust, 0xffd060); set(dust, { time: t, force: clamp(open * 2) * (1 - leave), tall: high });
    shine(beat, 0, v(0, 7, 4), 0xffb040, 260 * clamp(open) * (1 - leave));
  } };
}

/** 虹の橋が、卓の端から端へかかる。高いほど、色の帯が太い */
function bow(): Moment {
  const props = new Group();
  const bridge = new Shape(new TorusGeometry(9, 1, 2, 120, Math.PI).rotateY(0), light('float q = 1.0 - at.x; float on = 1.0 - smoothstep(time - 0.05, time, q); float band = abs(at.y - 0.5) * 2.0; float tip = smoothstep(time - 0.14, time, q); gl_FragColor = vec4(mix(rainbow(0.02 + band * 0.78), vec3(1.0), tip * 0.7), on * force);'));
  const rain = sparks(320, 'float a = 3.1416 * (1.0 - seed.x); float q = fract(seed.y + time * 0.6); p = vec3(cos(a) * 9.0, sin(a) * 9.0 - q * q * 9.0, (seed.z - 0.5) * 2.0); glow = (1.0 - q) * step(seed.x, time * 1.25 - 0.1); hue = seed.x;', 0.28);
  const head = halo();
  props.add(bridge, rain, head);
  return { props, still: 0.6, draw(beat) {
    const { t, life, n, room, tall } = beat;
    standing(props, beat);
    props.position.set(0, 0, 3); props.scale.setScalar(0.86);
    const force = glowing(t, life, 0.1, 0.4);
    const run = both(span(t, 0.05, 0.85));
    room(mix(1, 0.4, force));
    bridge.scale.set(1, 1, 0.6 + n * 0.16); set(bridge, { time: run * 1.06, force: 0.9 * force });
    const a = Math.PI * (1 - run);
    head.position.set(Math.cos(a) * 9, Math.sin(a) * 9, 0.6); head.scale.setScalar(5); dye(head, 0xfff4d0); set(head, { force: run < 1 ? force : 0 });
    set(rain, { time: t, force, tall, party: 1 });
    shine(beat, 0, v(Math.cos(a) * 7, 7, 2), 0xffe0ff, 130 * force);
  } };
}

// ---- 同時のロン ----

/** 同じ 1 枚が浮き上がって、画面を向く。終わりに、元の場所へ帰る */
function lifted(beat: Beat) {
  const { t, life, marks, tiles, goal, home, still, room } = beat;
  const center = v(0, 6, 0);
  const near = both(span(t, 0, 0.35)) * (1 - both(span(t, life - 0.35, life)));
  room(mix(1, 0.34, near));
  const won = tiles[marks[0] ?? -1];
  const pose = goal[marks[0] ?? -1];
  if (won && pose && !still) { won.at.copy(pose.at).lerp(center, near); won.turn.copy(pose.turn).slerp(facing(home as Parameters<typeof facing>[0], center), near); won.size = mix(pose.size, 2.6, near); won.held = false; }
  return { center, near };
}
/** 席から牌へ走る光 */
const ray = () => new Shape(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), light('float d = abs(at.y - 0.5) * 2.0; gl_FragColor = vec4(mix(color, vec3(1.0), pow(1.0 - d, 4.0)), pow(1.0 - d, 1.4) * smoothstep(0.0, 0.1, at.x) * force);'));
function lay(mesh: Mesh, from: Vector3, to: Vector3, wide: number, { home }: Beat) {
  const along = to.clone().sub(from);
  const long = Math.max(0.01, along.length());
  const middle = from.clone().add(to).multiplyScalar(0.5);
  along.divideScalar(long);
  const face = home.position.clone().sub(middle);
  const up = face.addScaledVector(along, -face.dot(along)).normalize();
  mesh.matrix.makeBasis(along, up, along.clone().cross(up)).setPosition(middle);
  mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.scale.set(long, 1, wide);
}

/** ダブロン: 2 つの席から光が走って、牌の上でぶつかる。割れた光が、それぞれの席へ帰る */
function clash(): Moment {
  const props = new Group();
  const sides = Array.from({ length: 2 }, () => ({ beam: ray(), orb: halo(), ring: wave(), dots: splash(150, 8, 5, 0.34) }));
  const spot = halo();
  for (const { beam, orb, ring, dots } of sides) props.add(beam, orb, ring, dots);
  props.add(spot);
  return { props, still: 0.45, draw(beat) {
    const { t, life, rivals, tall } = beat;
    const { center } = lifted(beat);
    const [hit, share] = [0.42, 1.2];
    for (const [i, { beam, orb, ring, dots }] of sides.entries()) {
      const { way, color } = rivals[i] ?? rivals[0]!;
      const seat = v(0, 1.2, 9.5).applyQuaternion(way);
      const run = span(t, 0.12, hit) ** 1.5;
      lay(beam, seat, seat.clone().lerp(center, Math.max(0.01, run)), 1.7, beat);
      dye(beam, color); set(beam, { force: run > 0 ? 1.3 * (1 - both(span(t, share, share + 0.3))) : 0 });
      const back = both(span(t, share, life - 0.2));
      orb.visible = t > share; glow(orb, beat, center.clone().lerp(seat, back).add(v(0, Math.sin(back * Math.PI) * 2.5, 0)), 6, color, 1.2 * (1 - span(t, life - 0.2, life)));
      spread(ring, v(0, 0, 0), t, hit + i * 0.16, 0.9, 13, color, 1.3);
      throwing(dots, center, t - hit - i * 0.05, tall, color, 1.5);
    }
    const flash = span(t, hit, hit + 0.08) * (1 - both(span(t, share, life - 0.1)));
    glow(spot, beat, center.clone().add(v(0, -0.5, -1.6)), 15, 0xffd9a0, 0.7 * flash);
    shine(beat, 0, center.clone().add(v(-5, 2, 3)), rivals[0]?.color ?? 0xffffff, 230 * flash);
    shine(beat, 1, center.clone().add(v(5, 2, 3)), rivals[1]?.color ?? 0xffffff, 230 * flash);
  } };
}

/** 三家和: 3 つの光が、渦を巻いて牌に集まる。ぶつかったあと、全部が牌に吸い込まれて、消える。流局なので、だれにも帰らない */
function trinity(): Moment {
  const props = new Group();
  const orbs = Array.from({ length: 3 }, () => Array.from({ length: 14 }, halo));
  const rings = Array.from({ length: 3 }, wave);
  const pull = sparks(620, 'float q = fract(seed.x + time * 0.8); float r = (1.0 - q * q) * (4.0 + seed.y * 9.0); float a = seed.z * 6.2832 + q * 5.0; p = vec3(cos(a) * r, (seed.w - 0.5) * 7.0 * (1.0 - q), sin(a) * r); glow = smoothstep(0.0, 0.3, q); hue = seed.z;', 0.3);
  const spot = halo();
  props.add(...orbs.flat(), ...rings, pull, spot);
  return { props, still: 0.4, draw(beat) {
    const { t, life, rivals, tall } = beat;
    const { center } = lifted(beat);
    const [hit, gone] = [1.35, 2.45];
    for (const [k, tail] of orbs.entries()) {
      const { way, color } = rivals[k] ?? rivals[0]!;
      const start = v(0, 0, 10).applyQuaternion(way);
      const from = Math.atan2(start.z, start.x);
      for (const [i, one] of tail.entries()) {
        const q = clamp(span(t, 0.1, hit) - i * 0.022);
        const r = 10.5 * (1 - q ** 1.7);
        const a = from + both(q) * TURN * 1.15;
        glow(one, beat, v(Math.cos(a) * r, 1.2 + (center.y - 1.2) * q, Math.sin(a) * r), 5 - i * 0.28, color, (1 - i / 15) * (i ? 0.55 : 1.2) * (q > 0 ? 1 : 0) * (1 - span(t, hit, hit + 0.25)));
      }
      spread(rings[k]!, v(0, 0, 0), t, hit + k * 0.15, 0.95, 14, color, 1.3);
    }
    const after = span(t, hit, hit + 0.1);
    const fade = 1 - both(span(t, gone, life - 0.1));
    pull.position.copy(center); set(pull, { time: t, force: after * fade * 1.1, tall, party: 1 });
    glow(spot, beat, center.clone().add(v(0, -0.5, -1.6)), mix(17, 2, both(span(t, hit + 0.3, gone))), 0xffffff, 0.75 * after * fade);
    shine(beat, 0, center.clone().add(v(0, 3, 5)), rivals[0]?.color ?? 0xffffff, 260 * after * fade);
  } };
}

/** 長さ（秒）。確定は、手の高さで長くなる */
export const SIGNS = { 糸: 1.3, 蛍: 1.3, 流れ星: 1.3, 蝶: 1.3, 霜: 1.3, 提灯: 1.3, 障子: 1.3, 虹の橋: 1.3, 挟み撃ち: 1.9, 三つ巴: 3 } as const;
export type SignName = keyof typeof SIGNS;
export const signs = (): Record<SignName, Moment> => ({ 糸: thread(), 蛍: fireflies(), 流れ星: meteor(), 蝶: butterfly(), 霜: frost(), 提灯: lanterns(), 障子: shoji(), 虹の橋: bow(), 挟み撃ち: clash(), 三つ巴: trinity() });

/** 何種類かある場面。どれが出るかは、そのたびに変わる */
export const OMENS: readonly SignName[] = ['糸', '蛍', '流れ星', '蝶', '霜'];
export const SURES: readonly SignName[] = ['提灯', '障子', '虹の橋'];
/** 前と同じものは選ばない */
export const pick = (from: readonly SignName[], last: SignName | undefined, random = Math.random): SignName => { const rest = from.filter((name) => name !== last); return rest[Math.floor(random() * rest.length)]!; };
