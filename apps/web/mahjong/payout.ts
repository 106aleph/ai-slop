// あがりの点が動くところ。点棒が、払う席から、もらう席へ飛ぶ。本数は、本物の点と同じ（1,000 点棒と 100 点棒）なので、高い手ほど、たくさん飛ぶ。
// 牌にもカメラにも触らない。席ごとの持ち点の数字は result.ts が出していて、点棒が出た席から減り、着いた席から増える。
import { BoxGeometry, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { around, both, clamp, crowd, dice, dye, halo, out, set, span, sparks, TURN, wave } from './props.ts';
import { glow, pillar, shine, splash, spread, throwing, type Moment } from './kit.ts';
import { solid, v } from './stage.ts';

/** 点の動きの時刻（秒）。last は、いちばん遅い 1 本が出るまで。fly は、1 本が飛ぶ時間 */
export const PAY = { leave: 0.15, last: 0.35, fly: 0.55, life: 1.7 } as const;
/** 1 本めが着く時刻と、全部が着く時刻 */
export const LAND = { from: PAY.leave + PAY.fly, to: PAY.leave + PAY.last + PAY.fly } as const;
/** 持ち点を出す場所。卓の真ん中から、どれだけ離れているか */
export const FRONT = 10;
/** 同時に飛ぶ、いちばん多い本数。これより多い分は、見分けが付かないので出さない */
const MOST = 140;
/** 道すじの数。3 人から 1 人へと、供託。同時のロンでは、あがった人の数 */
const WAYS = 4;
/** その点を、1,000 点棒と 100 点棒の何本で払うか */
export const sticksOf = (points: number) => ({ big: Math.floor(points / 1000), small: Math.floor((points % 1000) / 100) });

const AHEAD = v(1, 0, 0);
/** 席の前。持ち点の出る場所と同じ。席がなければ、供託のある、卓の真ん中 */
const place = (way: Quaternion | null) => way ? v(0, 0.5, FRONT).applyQuaternion(way) : v(0, 0.3, 0);

export function payout(): Moment {
  const props = new Group();
  const ivory = crowd(new BoxGeometry(3.4, 0.24, 0.46), solid(0xfff6e0, 0.75, 0.4), MOST);
  // 1,000 点棒は赤い点が 1 つ、100 点棒は黒い点の並び
  const red = crowd(new BoxGeometry(0.36, 0.28, 0.34), solid(0xd42a1e, 0.8), MOST);
  const black = crowd(new BoxGeometry(0.9, 0.28, 0.2), solid(0x20242a), MOST);
  const trails = Array.from({ length: WAYS }, () => sparks(130, `float q = (time - seed.x * ${PAY.last.toFixed(2)}) / ${PAY.fly.toFixed(2)} - seed.y * 0.12; float e = clamp(q, 0.0, 1.0); e = e * e * (3.0 - 2.0 * e); p = vec3(e, sin(e * 3.1416) * 4.7 + (seed.z - 0.5) * 0.9, (seed.w - 0.5) * 2.0); glow = step(0.0, q) * step(q, 1.0) * (0.3 + 0.7 * sin(e * 3.1416));`, 0.5));
  const ends = Array.from({ length: 3 }, () => ({ ring: wave(), spot: halo(), beam: pillar(1.5, 9), dots: splash(150, 5, 4.5, 0.3) }));
  props.add(ivory.mesh, red.mesh, black.mesh, ...trails, ...ends.flatMap(({ ring, spot, beam, dots }) => [ring, spot, beam, dots]));
  const none = new Quaternion();
  return { props, still: 0.62, draw(beat) {
    const { t, life, flows, n, tall, still } = beat;
    /** 満貫からは、着いたところが強く光る。安い手では、点棒と、薄い輪だけ */
    const high = clamp((n - 1) / 5);
    const leave = 1 - both(span(t, life - 0.5, life));
    let k = 0;
    for (const [lane, { from, to, points }] of flows.slice(0, WAYS).entries()) {
      const [a, b] = [place(from), place(to)];
      const { big, small } = sticksOf(points);
      const total = big + small;
      const along = b.clone().sub(a).setY(0);
      const side = v(-along.z, 0, along.x).normalize();
      // 隣の席へは、卓の真ん中へふくらむ。まっすぐ飛ぶと、名札の陰に入る
      const rise = a.clone().add(b).multiplyScalar(from ? -0.08 : 0).setY(1).normalize();
      const head = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along.clone().normalize(), rise, along.clone().normalize().cross(rise)));
      for (let i = 0; i < total && k < MOST; i++, k++) {
        const late = PAY.leave + (total > 1 ? i / (total - 1) : 0) * PAY.last;
        const q = still ? 1 : span(t, late, late + PAY.fly);
        const p = q * q * (3 - 2 * q);
        const size = q > 0 && q < 1 ? Math.min(1, q * 9, (1 - q) * 9) : 0;
        // 束がほどけて、着くところで、また 1 つに集まる
        const loose = Math.sin(p * Math.PI);
        const at = a.clone().lerp(b, p).addScaledVector(rise, loose * (3.8 + dice(k) * 1.8)).addScaledVector(side, (dice(k + 300) - 0.5) * (1 + loose * 3.6));
        const turn = head.clone().multiply(around(v(0, 0, 1), Math.cos(p * Math.PI) * 0.6)).multiply(around(AHEAD, (dice(k + 600) - 0.5) * TURN * (1 - p)));
        ivory.place(k, at, turn, size);
        red.place(k, at, turn, i < big ? size : 0);
        black.place(k, at, turn, i < big ? 0 : size);
      }
      const trail = trails[lane]!;
      trail.position.copy(a); trail.quaternion.copy(head); trail.scale.set(along.length(), 1, 1);
      dye(trail, 0xffa838); set(trail, { time: t - PAY.leave, force: still ? 0 : 0.8 + high * 0.7, tall });
    }
    for (let i = k; i < MOST; i++) for (const one of [ivory, red, black]) one.place(i, AHEAD, none, 0);
    for (const one of [ivory, red, black]) one.done();
    for (const trail of trails.slice(flows.length)) set(trail, { force: 0 });
    // もらう席。同時のロンなら、人数分
    const homes = [...new Set(flows.map(({ to }) => to))];
    const got = out(span(t, LAND.from, LAND.to)) * leave;
    for (const [i, { ring, spot, beam, dots }] of ends.entries()) {
      const to = homes[i];
      for (const one of [ring, spot, beam, dots]) one.visible = Boolean(to);
      if (!to) continue;
      const at: Vector3 = place(to);
      spread(ring, at, t, LAND.from, 0.8, 5 + high * 7, 0xffd98a, 0.5 + high * 0.9);
      glow(spot, beat, at, 7 + high * 5, 0xff9a3a, (0.3 + high * 0.55) * got);
      beam.position.copy(at).setY(0); dye(beam, 0xffd98a); set(beam, { force: high * 1.1 * got });
      throwing(dots, at, t - LAND.from, tall, 0xffd98a, high * 1.5 * leave);
      if (i < 2) shine(beat, i, at.clone().setY(4), 0xffa850, (50 + high * 220) * got);
    }
  } };
}
