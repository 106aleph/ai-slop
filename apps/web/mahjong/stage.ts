// 卓の中で起きる長い演出の、共通の段取り。光、カメラの寄り方、始まりと終わりの間合いを、ここでそろえる。
// カメラが寄るのは役満だけで、1 回寄ったら止まる。くり返し揺らしたり、寄ったり引いたりしない。画面酔いの元になるため。
import { type Mesh, MeshStandardMaterial, type Quaternion, Vector3 } from 'three';
import { both, clamp, clear, dye, facing, look, mix, out, part, rest, set, span, type Act, type Cast } from './props.ts';
import { kindOf } from './tiles.ts';

export const solid = (color: number, glow = 0, rough = 0.5) => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: rough });
export const lamp = ({ lights }: Cast, i: number, at: Vector3, color: number, force: number) => { const one = lights[i]!; one.position.copy(at); one.color.set(color); one.intensity = force; };
export const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** 縦長の画面では、横に並べるものを、内側へ寄せる */
export const narrow = ({ home }: Cast) => clamp(home.aspect / 0.95, 0.6);

/**
 * 役満のムービー。卓の牌には触らない。牌を散らすと、何でどうあがったかが分からなくなるので、河も、ほかの人の牌も見えない、別の場所で流す。
 * 始まりは、打ち上げ（launch.ts）でカメラが空を向いているあいだ。終わったら、あがったときのままの卓に切り替わる
 */
export function film({ props, still, draw }: Act): Act {
  return { props, still, draw(cast) {
    const { t, life, tiles, hero, hand, lights, room } = cast;
    if (t >= life && !cast.hold) { look(cast, v(0, 0, 0), 0, 0, 1, 0, 1); rest(cast, 1); for (const light of lights) light.intensity = 0; room(1); return; }
    const mine = new Set([...hand, hero]);
    for (const [i, tile] of tiles.entries()) {
      // あがった人の手牌は、空から降りてくる。ほかの牌は、舞台の下で出番を待つ
      if (mine.has(i)) { if (i !== hero || tile.held) { tile.at.set(tile.held ? 0 : tile.at.x * 0.4, 26, tile.held ? 0 : tile.at.z * 0.4); tile.size = 1; } }
      else if (tile.held) tile.size = 0;
      else tile.at.y -= 7;
      tile.held = false;
    }
    // 元の場所へ帰る動きは見せない。卓の牌は、初めから動いていないため
    draw({ ...cast, life: life + 10 });
    for (const [i, tile] of tiles.entries()) if (!mine.has(i) && tile.at.y < -0.8) tile.size = 0;
  } };
}

/** hero はあがり牌の場所。hit 秒で、カメラが止まる */
export interface Shot { hit: number; hero: Vector3; size?: number; aim: Vector3; way: [number, number]; down: [number, number]; far: [number, number]; dark: number }
export function open(cast: Cast, { hit, hero, size = 1.6, aim, way, down, far, dark }: Shot) {
  const { t, life, tiles, eye, still, room } = cast;
  const here = 1 - both(span(t, life - 0.6, life));
  const k = still ? 1 : both(span(t, 0, hit));
  look(cast, aim, mix(...way, k), mix(...down, k), mix(...far, k), both(span(t, 0, 0.9)), 1 - here);
  /** あがり牌のほかの、手の牌 */
  const others = cast.hand.filter((one) => one !== cast.hero).sort((a, b) => kindOf(a) - kindOf(b) || a - b);
  for (const one of cast.hand) tiles[one]!.held = false;
  clear(cast, here);
  room(mix(1, dark, both(span(t, 0, 0.7)) * here));
  const kept = new Set(cast.hand);
  const crew = [...tiles.keys()].filter((i) => i !== cast.hero && !kept.has(i) && tiles[i]!.size > 0);
  const won = tiles[cast.hero]!;
  const near = (still ? 1 : both(span(t, 0, 0.7)));
  won.at.lerp(hero, near);
  won.size = mix(won.size, size, near);
  won.turn.slerp(facing(eye, hero), near);
  /** 牌を、ほかの場所へ運ぶ。p が 0 なら元の場所。high だけ、弧を描いて飛ぶ */
  const put = (i: number, at: Vector3, big: number, p: number, turn: Quaternion = facing(eye, at), high = 0) => {
    const tile = tiles[i]!;
    const q = (still ? 1 : p) * here;
    tile.at.lerp(at, q).add(v(0, Math.sin(q * Math.PI) * high, 0));
    tile.turn.slerp(turn, q);
    tile.size = mix(tile.size, big, q);
  };
  const end = () => { part(cast, here * near); rest(cast, 1 - here); };
  return { here, others, crew, won, near, put, end, after: span(t, hit, hit + 0.5) * here };
}
/**
 * 役満のほかの、点数の名前の演出。拡大するのは役満だけなので、カメラは寄らず、あがり牌も、その場から動かず、大きくもならない。
 * まわりの景色だけが変わる。卓の牌も手牌も崩さず、牌で魚や竜を作るときは、写し（copies）を使う
 */
export function stay(cast: Cast, { hit, dark }: { hit: number; dark: number }) {
  const { t, life, tiles, copies, eye, home, start, still, room, hero } = cast;
  const here = 1 - both(span(t, life - 0.6, life));
  // 役満の演出から続くときだけ、ふだんの場所へ帰る
  const p = still ? 1 : both(span(t, 0, 0.6));
  eye.position.lerpVectors(start.position, home.position, p);
  eye.quaternion.slerpQuaternions(start.quaternion, home.quaternion, p);
  rest(cast, p);
  room(mix(1, dark, both(span(t, 0, 0.7)) * here));
  const crew = [...copies.keys()].filter((i) => i !== hero).slice(0, 104);
  // 飛んできた写しが、あがり牌に重ならないようにする
  const end = () => { const flock = [...copies]; flock[hero] = tiles[hero]!; part({ ...cast, tiles: flock }, here * p); };
  return { here, crew, end, after: span(t, hit, hit + 0.5) * here };
}
/** ふだんのカメラは、高いところから見下ろす。高いものほど画面の奥にずれて見えるので、景色は手前に寄せて、低くする */
export const NEARER = 10;
/** 名前が出る瞬間に、卓を走る輪 */
export const burst = (ring: Mesh, t: number, hit: number, color: number, here: number, y = 0.12) => { const q = span(t, hit, hit + 1.1); ring.position.set(0, y, 0); ring.scale.setScalar(1 + out(q) * 17); dye(ring, color); set(ring, { force: q > 0 && q < 1 ? (1 - q) * here : 0 }); };
/** 後ろの、大きな丸い光 */
export const back = (glow: Mesh, { eye }: Cast, at: Vector3, size: number, color: number, force: number) => { glow.position.copy(at); glow.quaternion.copy(eye.quaternion); glow.scale.setScalar(size); dye(glow, color); set(glow, { force }); };
