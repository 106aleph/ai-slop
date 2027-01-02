// 卓の中で起きる長い演出の、共通の段取り。光、カメラの寄り方、始まりと終わりの間合いを、ここでそろえる。
// どの演出でも、牌は卓の上と同じ大きさのままで、カメラも寄らない。役満のカメラは、同じ距離のまま 1 回だけ回って止まる。くり返し揺らしたり、寄ったり引いたりしない。画面酔いの元になるため。
import { type Mesh, MeshStandardMaterial, type Quaternion, Vector3 } from 'three';
import { both, clamp, clear, dye, facing, look, mix, out, part, rest, set, span, type Act, type Cast } from './props.ts';
import { kindOf } from './tiles.ts';

export const solid = (color: number, glow = 0, rough = 0.5) => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: rough });
export const lamp = ({ lights }: Cast, i: number, at: Vector3, color: number, force: number) => { const one = lights[i]!; one.position.copy(at); one.color.set(color); one.intensity = force; };
export const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** 縦長の画面では、横に並べるものを、内側へ寄せる */
export const narrow = ({ home }: Cast) => clamp(home.aspect / 0.95, 0.6);

/**
 * 役満の舞台を、景色だけ広くする。中では、今までどおりの近さで組み立てて、最後に、場所と景色だけを WIDE 倍に引きのばす。
 * 牌の大きさは変えないので、遠くから見ても景色は画面いっぱいで、牌は卓の上と同じ大きさに見える
 */
export const WIDE = 1.6;
/** 舞台の中で、牌どうしをくっつけて並べるときの、1 枚分。牌は引きのばされないので、その分だけ詰める */
export const SNUG = 1.12 / WIDE;
export function wide({ props, still, draw }: Act): Act {
  props.scale.setScalar(WIDE);
  return { props, still, draw(cast) {
    const shrink = ({ x, y, z }: Vector3) => v(x, y, z).divideScalar(WIDE);
    const home = cast.home.clone();
    home.position.divideScalar(WIDE);
    home.updateMatrixWorld();
    for (const { at } of cast.tiles) at.divideScalar(WIDE);
    draw({ ...cast, home, tall: cast.tall * WIDE, start: { position: shrink(cast.start.position), quaternion: cast.start.quaternion }, seat: { ...cast.seat, at: shrink(cast.seat.at) } });
    for (const { at } of cast.tiles) at.multiplyScalar(WIDE);
    if (cast.still) cast.eye.position.copy(cast.home.position); else cast.eye.position.multiplyScalar(WIDE);
    for (const light of cast.lights) { light.position.multiplyScalar(WIDE); light.intensity *= WIDE ** light.decay; }
  } };
}

/** 牌を、卓の中へ沈める。沈みきったら消すので、そのあとは動かせない。低いカメラや縦長の画面では、卓の下まで見えるため */
const bury = ({ tiles, still }: Cast, crew: readonly number[], deep: number) => { if (!still) for (const i of crew) { const tile = tiles[i]!; tile.at.y -= deep; if (tile.at.y < -1.2) tile.size = 0; } };

/** hero はあがり牌の場所。hit 秒で、カメラが止まる。away を渡すと、その秒に、あがり牌が先に元の場所へ帰る */
export interface Shot { hit: number; hero: Vector3; aim: Vector3; way: [number, number]; down: [number, number]; dark: number; away?: number }
/** ふだんのカメラと同じ距離。縦長の画面で look が引く分は、先に割っておく */
export const afar = ({ position, aspect }: Cast['home']) => position.length() / Math.max(1, 1.02 / aspect) ** 0.82;
export function open(cast: Cast, { hit, hero, aim, way, down, dark, away }: Shot) {
  const { t, life, tiles, eye, still, room } = cast;
  const here = 1 - both(span(t, life - 0.6, life));
  const k = still ? 1 : both(span(t, 0, hit));
  look(cast, aim, mix(...way, k), mix(...down, k), afar(cast.home), both(span(t, 0, 0.9)), 1 - here);
  /** あがり牌のほかの、手の牌 */
  const others = cast.hand.filter((one) => one !== cast.hero).sort((a, b) => kindOf(a) - kindOf(b) || a - b);
  for (const one of cast.hand) tiles[one]!.held = false;
  clear(cast, here);
  room(mix(1, dark, both(span(t, 0, 0.7)) * here));
  const kept = new Set(cast.hand);
  const crew = [...tiles.keys()].filter((i) => i !== cast.hero && !kept.has(i) && !tiles[i]!.held && tiles[i]!.size > 0 && tiles[i]!.at.y >= 0);
  /** 手に入っていない牌を、卓の中へ沈める */
  const sink = (p = both(span(t, 0.1, 0.9))) => { bury(cast, crew, 3.2 * p * here); };
  const won = tiles[cast.hero]!;
  const near = (still ? 1 : both(span(t, 0, 0.7))) * (away === undefined || still ? 1 : 1 - both(span(t, away - 0.5, away)));
  won.at.lerp(hero, near);
  // 手の中の牌は、画面のすぐ前に小さく置いてある。卓に出るときに、卓の牌と同じ大きさにそろえる
  won.size = mix(won.size, 1, near);
  won.turn.slerp(facing(eye, hero), near);
  /** 牌を、大きさはそのままで、ほかの場所へ運ぶ。p が 0 なら元の場所。high だけ、弧を描いて飛ぶ */
  const put = (i: number, at: Vector3, p: number, turn: Quaternion = facing(eye, at), high = 0) => {
    const tile = tiles[i]!;
    const q = (still ? 1 : p) * here;
    tile.at.lerp(at, q).add(v(0, Math.sin(q * Math.PI) * high, 0));
    tile.turn.slerp(turn, q);
    tile.size = mix(tile.size, 1, q);
  };
  const end = () => { part(cast, here * near); rest(cast, 1 - here); };
  return { here, others, crew, sink, won, near, put, end, after: span(t, hit, hit + 0.5) * here };
}
/**
 * 役満のほかの、点数の名前の演出。カメラは動かず、あがり牌も、その場から動かず、大きくもならない。
 * まわりの景色だけが変わる。返すものは open と同じ
 */
export function stay(cast: Cast, { hit, dark }: { hit: number; dark: number }) {
  const { t, life, tiles, eye, home, start, still, room, hero } = cast;
  const here = 1 - both(span(t, life - 0.6, life));
  // 役満の演出から続くときだけ、ふだんの場所へ帰る
  const p = still ? 1 : both(span(t, 0, 0.6));
  eye.position.lerpVectors(start.position, home.position, p);
  eye.quaternion.slerpQuaternions(start.quaternion, home.quaternion, p);
  rest(cast, p);
  clear(cast, here);
  room(mix(1, dark, both(span(t, 0, 0.7)) * here));
  const crew = [...tiles.keys()].filter((i) => i !== hero && !tiles[i]!.held && tiles[i]!.size > 0 && tiles[i]!.at.y >= 0);
  const sink = (q = both(span(t, 0.1, 0.9))) => { if (!still) for (const i of crew) tiles[i]!.at.y -= 3.2 * q * here; };
  return { here, crew, sink, end: (limit = 0.97) => part(cast, here * p, limit), after: span(t, hit, hit + 0.5) * here };
}
/** ふだんのカメラは、高いところから見下ろす。高いものほど画面の奥にずれて見えるので、景色は手前に寄せて、低くする */
export const NEARER = 10;
/** 名前が出る瞬間に、卓を走る輪 */
export const burst = (ring: Mesh, t: number, hit: number, color: number, here: number, y = 0.12) => { const q = span(t, hit, hit + 1.1); ring.position.set(0, y, 0); ring.scale.setScalar(1 + out(q) * 17); dye(ring, color); set(ring, { force: q > 0 && q < 1 ? (1 - q) * here : 0 }); };
/** 後ろの、大きな丸い光 */
export const back = (glow: Mesh, { eye }: Cast, at: Vector3, size: number, color: number, force: number) => { glow.position.copy(at); glow.quaternion.copy(eye.quaternion); glow.scale.setScalar(size); dye(glow, color); set(glow, { force }); };
