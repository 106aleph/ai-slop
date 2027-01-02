// 対局の途中の演出の、部品。光、輪、しぶき、柱、ひび、稲妻。
import { BoxGeometry, type Camera, CylinderGeometry, type Group, Mesh, PlaneGeometry, type PointLight, Quaternion, Vector3 } from 'three';
import { crowd, dice, dye, light, out, set, span, sparks, UP, type Pose } from './props.ts';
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
  /** 何人めの立直か。または、手の高さ（2 が満貫、6 が役満） */
  n: number;
  /** 同時にロンした人の、席の向きと色 */
  rivals: readonly { way: Quaternion; color: number }[];
  /** 点の動き。だれから、だれへ、何点か。from がなければ、供託から */
  flows: readonly { from: Quaternion | null; to: Quaternion; points: number }[];
  color: number; tall: number; still: boolean;
  lights: readonly PointLight[]; room: (bright: number) => void; home: Camera;
}
export interface Moment { readonly props: Group; readonly still: number; draw(beat: Beat): void }

/** 出て、消える。0 から 1 */
export const glowing = (t: number, life: number, quick = 0.12, slow = 0.4) => span(t, 0, quick) * (1 - span(t, life - slow, life));
export const middle = ({ marks, goal }: Beat) => { const at = v(0, 0, 0); for (const i of marks) at.add(goal[i]!.at); return at.multiplyScalar(1 / Math.max(1, marks.length)); };
export const shine = ({ lights }: Beat, i: number, at: Vector3, color: number, force: number) => { const one = lights[i]!; one.position.copy(at); one.color.set(color); one.intensity = force; };
/** 輪が、at から広がる */
export const spread = (ring: Mesh, at: Vector3, t: number, from: number, long: number, size: number, color: number, force = 1) => { const q = span(t, from, from + long); ring.position.set(at.x, 0.1, at.z); ring.scale.setScalar(0.4 + out(q) * size); dye(ring, color); set(ring, { force: q > 0 && q < 1 ? (1 - q) * force : 0 }); };
/** いつもカメラを向く光 */
export const glow = (mesh: Mesh, { home }: Beat, at: Vector3, size: number, color: number, force: number) => { mesh.position.copy(at); mesh.quaternion.copy(home.quaternion); mesh.scale.setScalar(size); dye(mesh, color); set(mesh, { force }); };
/** 粒。一度だけ飛び散って落ちる。time が 0 より前は見えない */
export const splash = (count: number, wide: number, high: number, size = 0.3) => sparks(count, `float a = seed.x * 6.2832; float q = time * (0.8 + seed.y * 0.5); p = vec3(cos(a) * seed.z * ${wide.toFixed(1)} * (1.0 - exp(-q * 3.0)), max(0.0, ${high.toFixed(1)} * (0.3 + seed.w) * q * 2.4 - 9.0 * q * q), sin(a) * seed.z * ${wide.toFixed(1)} * (1.0 - exp(-q * 3.0))); glow = step(0.0, time) * max(0.0, 1.0 - q);`, size);
export const throwing = (dots: ReturnType<typeof splash>, at: Vector3, time: number, tall: number, color: number, force = 1.3, party = 0) => { dots.position.copy(at); dye(dots, color); set(dots, { time, force, tall, party }); };
/** 光の柱 */
export const pillar = (r: number, high: number) => new Mesh(new CylinderGeometry(r * 0.8, r, high, 32, 1, true).translate(0, high / 2, 0), light('float d = abs(dot(side, see)); gl_FragColor = vec4(mix(color, vec3(1.0), d * 0.55), force * d * d * pow(1.0 - at.y, 1.4));'));
/** 卓に走る、光るひび */
export const cracks = () => { const mesh = new Mesh(new PlaneGeometry(1, 1), light('vec2 p = at - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x) / 6.2832 * 9.0; a += (noise(vec2(r * 9.0, floor(a + 0.5))) - 0.5) * 0.7; float way = abs(fract(a) - 0.5); float line = 1.0 - smoothstep(0.0, 0.05 / (r + 0.12), way * r); gl_FragColor = vec4(mix(color, vec3(1.0), line * 0.5), line * step(r, time) * (1.0 - r) * force);')); mesh.rotation.x = -Math.PI / 2; return mesh; };
/** 稲妻。上から at まで、折れ曲がって落ちる */
export function bolt(color: number) {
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
