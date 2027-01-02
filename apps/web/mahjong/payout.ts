// あがりの点が動くところ。点棒が、払う席から、もらう席へ飛ぶ。点棒は 5 種類で、本物の卓と同じように、大きい点棒で払って、お釣りをもらう。
// 牌にもカメラにも触らない。席ごとの持ち点の数字は result.ts が出していて、点棒が出た席から減り、着いた席から増える。
import { BoxGeometry, Color, Group, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { around, both, clamp, crowd, dye, halo, out, set, span, sparks, wave } from './props.ts';
import { glow, pillar, shine, splash, spread, throwing, type Moment } from './kit.ts';
import { v } from './stage.ts';

/** 点棒の種類。大きい順 */
export const STICKS = [10_000, 5000, 1000, 500, 100] as const;
export type Stick = (typeof STICKS)[number];
/** その点を、いちばん少ない本数で出す */
const fewest = (points: number): Stick[] => { const out: Stick[] = []; for (const stick of STICKS) while (points >= stick) { out.push(stick); points -= stick; } return out; };
/**
 * 本物の卓の払い方。大きい点棒で払って、お釣りをもらう。やり取りする本数が、合わせていちばん少なくなる組み合わせを選ぶ。同じ本数なら、お釣りの少ないほう。
 * 8,000 点なら、10,000 点棒を 1 本出して、1,000 点棒が 2 本返る
 */
export function settle(points: number): { pay: Stick[]; back: Stick[] } {
  let best = { pay: fewest(points), back: [] as Stick[] };
  for (let change = 100; change < 10_000; change += 100) {
    const [pay, back] = [fewest(points + change), fewest(change)];
    if (pay.length + back.length < best.pay.length + best.back.length) best = { pay, back };
  }
  return best;
}
/** 供託は、立直した人が出した 1,000 点棒を、そのまま渡す */
const handed = (from: unknown, points: number) => from === null ? { pay: Array.from({ length: Math.round(points / 1000) }, (): Stick => 1000), back: [] as Stick[] } : settle(points);

/** 点の動きの時刻（秒）。払う点棒が leave で出始めて、全部着いたあと、お釣りが back で返る。last は、いちばん遅い 1 本が出るまで。fly は、1 本が飛ぶ時間 */
export const PAY = { leave: 0.1, last: 0.2, fly: 0.5, back: 0.85, life: 2, done: 2.6 } as const;
/** 払った点棒の、1 本めが着く時刻と、全部が着く時刻 */
export const LAND = { from: PAY.leave + PAY.fly, to: PAY.leave + PAY.last + PAY.fly } as const;
/** お釣りが、全部着く時刻 */
const CHANGED = PAY.back + PAY.last + PAY.fly;
/** お釣りのある払いが、1 つでもあるか */
export const hasChange = (flows: readonly { from: unknown; points: number }[]) => flows.some(({ from, points }) => handed(from, points).back.length > 0);
/** 点の数字が、動き終わる時刻 */
export const endOf = (flows: readonly { from: unknown; points: number }[]) => hasChange(flows) ? CHANGED : LAND.to;
/** 持ち点を出す場所。卓の真ん中から、どれだけ離れているか */
export const FRONT = 10;
/** 同時に見せる、いちばん多い本数。ふつうは、全員の分を合わせても 30 本に届かない */
const MOST = 72;
/** 1 本に付ける印の、いちばん多い数 */
const DOTS = 8;
/** 道すじの数。3 人から 1 人へと、供託。同時のロンでは、あがった人の数。お釣りは、別に数える */
const WAYS = 4;
/** 種類ごとの、地の色と、印の場所と、印の色。1,000 点棒は、立直で出すものと同じ */
const row = (...xs: number[]) => xs.map((x) => [x, 0] as const);
const LOOKS: Readonly<Record<Stick, { body: number; mark: number; marks: readonly (readonly [number, number])[] }>> = {
  10000: { body: 0xf0705c, mark: 0xfff6e0, marks: row(-1.2, -0.6, 0, 0.6, 1.2) },
  5000: { body: 0xf7c03c, mark: 0xc8281c, marks: row(-0.7, 0, 0.7) },
  1000: { body: 0xfffaf0, mark: 0xd42a1e, marks: row(0) },
  500: { body: 0x62c48c, mark: 0xfff6e0, marks: row(-0.4, 0.4) },
  100: { body: 0xfffaf0, mark: 0x20242a, marks: [-0.9, -0.3, 0.3, 0.9].flatMap((x) => [[x, -0.19], [x, 0.19]] as const) },
};

const AHEAD = v(1, 0, 0);
/** 席の前。持ち点の出る場所と同じ。席がなければ、供託のある、卓の真ん中 */
const place = (way: Quaternion | null) => way ? v(0, 0.5, FRONT).applyQuaternion(way) : v(0, 0.3, 0);

export function payout(): Moment {
  const props = new Group();
  // 色をそのまま見せる。灯りで色が変わると、種類が見分けにくい
  const bodies = crowd(new BoxGeometry(5, 0.3, 0.8), new MeshBasicMaterial(), MOST);
  const dots = crowd(new BoxGeometry(0.28, 0.36, 0.24), new MeshBasicMaterial(), MOST * DOTS);
  const tint = new Color();
  for (let i = 0; i < MOST; i++) bodies.mesh.setColorAt(i, tint);
  for (let i = 0; i < MOST * DOTS; i++) dots.mesh.setColorAt(i, tint);
  const trails = Array.from({ length: WAYS * 2 }, () => sparks(130, `float q = (time - seed.x * ${PAY.last.toFixed(2)}) / ${PAY.fly.toFixed(2)} - seed.y * 0.12; float e = clamp(q, 0.0, 1.0); e = e * e * (3.0 - 2.0 * e); p = vec3(e, sin(e * 3.1416) * 4.7 + (seed.z - 0.5) * 0.9, (seed.w - 0.5) * 2.0); glow = step(0.0, q) * step(q, 1.0) * (0.3 + 0.7 * sin(e * 3.1416));`, 0.5));
  const ends = Array.from({ length: 3 }, () => ({ ring: wave(), spot: halo(), beam: pillar(1.5, 9), rain: splash(150, 5, 4.5, 0.3) }));
  props.add(bodies.mesh, dots.mesh, ...trails, ...ends.flatMap(({ ring, spot, beam, rain }) => [ring, spot, beam, rain]));
  const none = new Quaternion();
  return { props, still: 0.62, draw(beat) {
    const { t, life, flows, n, tall, still } = beat;
    /** 満貫からは、着いたところが強く光る。安い手では、点棒と、薄い輪だけ */
    const high = clamp((n - 1) / 5);
    const leave = 1 - both(span(t, life - 0.5, life));
    let k = 0;
    const lanes = flows.slice(0, WAYS).flatMap(({ from, to, points }) => {
      const { pay, back } = handed(from, points);
      return [{ a: from, b: to, sticks: pay, start: PAY.leave }, { a: to, b: from, sticks: back, start: PAY.back }];
    });
    for (const [lane, trail] of trails.entries()) {
      const now = lanes[lane];
      if (!now?.sticks.length) { set(trail, { force: 0 }); continue; }
      const { sticks, start } = now;
      const [a, b] = [place(now.a), place(now.b)];
      const along = b.clone().sub(a).setY(0);
      const side = v(-along.z, 0, along.x).normalize();
      // 隣の席へは、卓の真ん中へふくらむ。まっすぐ飛ぶと、名札の陰に入る
      const rise = a.clone().add(b).multiplyScalar(now.a && now.b ? -0.08 : 0).setY(1).normalize();
      const head = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along.clone().normalize(), rise, along.clone().normalize().cross(rise)));
      const total = sticks.length;
      for (const [i, stick] of sticks.entries()) {
        if (k >= MOST) break;
        const late = start + (total > 1 ? i / (total - 1) : 0) * PAY.last;
        const q = still ? 1 : span(t, late, late + PAY.fly);
        const p = q * q * (3 - 2 * q);
        const size = q > 0 && q < 1 ? Math.min(1, q * 9, (1 - q) * 9) : 0;
        // 横に並んで飛び、着くところで、また 1 つに集まる。重ならないので、何を何本払ったかが読める
        const loose = Math.sin(p * Math.PI);
        const at = a.clone().lerp(b, p).addScaledVector(rise, loose * 4.7).addScaledVector(side, (i - (total - 1) / 2) * (0.3 + loose * 1));
        const turn = head.clone().multiply(around(v(0, 0, 1), Math.cos(p * Math.PI) * 0.6));
        const { body, mark, marks } = LOOKS[stick];
        bodies.place(k, at, turn, size);
        bodies.mesh.setColorAt(k, tint.set(body));
        for (let j = 0; j < DOTS; j++) {
          const [x, z] = marks[j] ?? [0, 0];
          dots.place(k * DOTS + j, v(x, 0, z).multiplyScalar(size).applyQuaternion(turn).add(at), turn, marks[j] ? size : 0);
          dots.mesh.setColorAt(k * DOTS + j, tint.set(mark));
        }
        k++;
      }
      trail.position.copy(a); trail.quaternion.copy(head); trail.scale.set(along.length(), 1, 1);
      dye(trail, 0xffa838); set(trail, { time: t - start, force: still ? 0 : 0.8 + high * 0.7, tall });
    }
    for (let i = k; i < MOST; i++) { bodies.place(i, AHEAD, none, 0); for (let j = 0; j < DOTS; j++) dots.place(i * DOTS + j, AHEAD, none, 0); }
    for (const { mesh, done } of [bodies, dots]) { done(); mesh.instanceColor!.needsUpdate = true; }
    // もらう席。同時のロンなら、人数分
    const homes = [...new Set(flows.map(({ to }) => to))];
    const got = out(span(t, LAND.from, LAND.to)) * leave;
    for (const [i, { ring, spot, beam, rain }] of ends.entries()) {
      const to = homes[i];
      for (const one of [ring, spot, beam, rain]) one.visible = Boolean(to);
      if (!to) continue;
      const at: Vector3 = place(to);
      spread(ring, at, t, LAND.from, 0.8, 5 + high * 7, 0xffd98a, 0.5 + high * 0.9);
      glow(spot, beat, at, 7 + high * 5, 0xff9a3a, (0.3 + high * 0.55) * got);
      beam.position.copy(at).setY(0); dye(beam, 0xffd98a); set(beam, { force: high * 1.1 * got });
      throwing(rain, at, t - LAND.from, tall, 0xffd98a, high * 1.5 * leave);
      if (i < 2) shine(beat, i, at.clone().setY(4), 0xffa850, (50 + high * 220) * got);
    }
  } };
}
