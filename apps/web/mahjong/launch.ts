// 役満の入り口。あがり牌が、元の大きさのまま真上へ飛び上がり、手牌が 1 枚ずつあとを追う。そのまま、役ごとの演出（legends.ts）に続く。
// 牌は拡大しない。カメラは寄らずに低く回って、飛んでいく牌を見上げる。飛んだ牌は、次の演出の中へ、上から降りてくる。
import { Group, Vector3 } from 'three';
import { around, both, clamp, halo, look, mix, set, span, sparks, dye, UP, wave, type Act } from './props.ts';
import { pillar } from './kit.ts';
import { back, lamp, v } from './stage.ts';

/** 長さと、あがり牌が飛び上がる時刻（秒） */
export const LAUNCH = { life: 1.3, off: 0.38 } as const;
/** あがり牌が飛び上がってから、画面の外へ出るまで。手牌は、そのあいだに 1 枚ずつ続く */
const FLY = 0.72;

export function launch(): Act {
  const props = new Group();
  const beam = pillar(0.8, 26);
  const ring = wave();
  const spot = halo();
  // 牌のあとを、光の粒が追いかける
  const trail = sparks(300, 'float q = clamp(time * (1.1 + seed.y * 0.9), 0.0, 1.0); float a = seed.x * 6.2832; float r = 0.25 + seed.z * (0.5 + q * 1.6); p = vec3(cos(a) * r, q * (6.0 + seed.w * 20.0), sin(a) * r); glow = (1.0 - q) * step(0.001, time);', 0.34);
  props.add(beam, ring, spot, trail);
  return { props, still: 0, draw(cast) {
    const { t, tiles, hero, hand, home, still, room, tall, seat } = cast;
    const { off, life } = LAUNCH;
    if (still) { for (const one of [beam, ring, spot, trail]) set(one, { force: 0 }); look(cast, v(0, 0, 0), 0, 0, 1, 0, 0); return; }
    // 近づいて見えないように、ふだんとほぼ同じ距離のまま、向きだけを変える。縦長の画面で look が引く分は、先に割っておく
    const far = home.position.length() * 0.85;
    look(cast, v(0, 6, 0), 0, 0.42, far / Math.max(1, 1.02 / home.aspect) ** 0.82, both(span(t, 0, off + 0.35)), 0);
    room(mix(1, 0.3, span(t, 0, 0.3)));
    const mine = new Set([...hand, hero]);
    const high = new Vector3(0, 1, 0).applyQuaternion(home.quaternion);
    const ahead = new Vector3(0, 0, -1).applyQuaternion(home.quaternion);
    const order = [hero, ...hand.filter((one) => one !== hero)];
    for (const [n, i] of order.entries()) {
      const tile = tiles[i]!;
      const from = off + (n ? 0.06 + n * 0.014 : 0);
      const p = span(t, from, from + FLY) ** 1.5;
      if (tile.held) {
        // 自分の手牌は、画面にくっついているので、画面の上へ抜ける
        const deep = tile.at.clone().sub(home.position).dot(ahead);
        tile.at.addScaledVector(high, deep * 2 * Math.tan((home.fov * Math.PI) / 360) * 1.25 * p);
        tile.turn.premultiply(around(ahead, p * (n % 2 ? 1 : -1) * (n ? 0.5 : 0)));
      } else { tile.at.y += far * 0.72 * p; tile.turn.premultiply(around(UP, p * Math.PI * 2)); }
    }
    // ほかの手牌は、画面の下へよける。卓の牌は、飛び上がった勢いで、小さく跳ねる
    for (const [i, tile] of tiles.entries()) {
      if (mine.has(i) || !tile.size) continue;
      if (tile.held) tile.at.addScaledVector(high, -6 * both(span(t, 0, 0.5)));
      else if (tile.at.y >= 0) { const far = Math.hypot(tile.at.x - seat.at.x, tile.at.z - seat.at.z); const hop = span(t, off + far * 0.018, off + far * 0.018 + 0.42); tile.at.y += Math.sin(hop * Math.PI) * 1.1 * clamp(1 - far / 16); }
    }
    const glued = seat.held;
    const base = glued ? v(0, 0, 0) : seat.at.clone();
    const force = span(t, off, off + 0.06) * (1 - both(span(t, off + 0.4, life)));
    beam.position.copy(base); dye(beam, 0xffd98a); set(beam, { force: glued ? 0 : 0.4 * force });
    trail.position.copy(base); dye(trail, 0xffe2a8); set(trail, { time: Math.max(0, t - off), force: glued ? 0 : 1.1 * force, tall });
    const q = span(t, off, off + 0.7);
    ring.position.copy(base).setY(0.12); ring.scale.setScalar(1 + (1 - (1 - q) ** 3) * 12); dye(ring, 0xffd98a); set(ring, { force: q > 0 && q < 1 ? 1.2 * (1 - q) : 0 });
    back(spot, cast, base.clone().setY(0.8), 10, 0xffc860, glued ? 0 : 0.7 * force);
    lamp(cast, 0, v(0, 9, 10), 0xfff0d8, 110 * span(t, 0, 0.3));
    lamp(cast, 1, base.clone().add(v(0, 3, 0)), 0xffc860, 300 * force);
  } };
}
