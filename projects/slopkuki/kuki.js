// FORTRAN の置き場（COMMON）に部屋を書いて、計算してもらって、読む
export const NX = 72; export const NY = 48; export const DX = 0.1; const PEOPLE = 12;
// kuki.inc と同じ順番
const REALS = { t: NX * NY, c: NX * NY, u: (NX + 1) * NY, v: NX * (NY + 1), p: NX * NY, dust: NX * NY, px: PEOPLE, py: PEOPLE, tout: 1, tset: 1, ax: 1, ay: 1, au: 1, av: 1, fx: 1, fy: 1, fu: 1, fv: 1, clock: 1, gave: 1 };
const INTS = { solid: NX * NY, mu: (NX + 1) * NY, mv: NX * (NY + 1), np: 1, iair: 1, ifan: 1 };
// 壁の穴。side は 左、右、上、下。from から to までのマス
export const HOLES = { 窓: [['左', 8, 18], ['左', 28, 38]], ドア: [['下', 58, 66]], すきま: [['下', 58, 59]], 換気扇: [['右', 5, 8]] };

export async function open(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes); const { memory, room_, ready_, walls_, step_ } = instance.exports;
  const see = {}; let at = room_.value;
  for (const [name, size] of Object.entries(REALS)) { see[name] = new Float64Array(memory.buffer, at, size); at += size * 8; }
  for (const [name, size] of Object.entries(INTS)) { see[name] = new Int32Array(memory.buffer, at, size); at += size * 4; }
  // STEP の引数は、番地で渡す。いちばん後ろの人の場所を借りる
  const times = new Int32Array(memory.buffer, see.px.byteOffset + (PEOPLE - 1) * 8, 1);
  const hole = ([side, from, to], kind) => { for (let k = from; k < to; k++) { if (side === '左' || side === '右') see.mu[k * (NX + 1) + (side === '左' ? 0 : NX)] = kind; else see.mv[(side === '上' ? 0 : NY) * NX + k] = kind; } };
  return {
    see,
    // 部屋の様子。people は [横, 縦] の列、screens は [横, 縦, 横の数, 縦の数]（マス）
    set({ people, screens = [], windows = [false, false], door = false, vent = false, outside, air, fan }) {
      see.np[0] = Math.min(people.length, PEOPLE - 1); people.slice(0, PEOPLE - 1).forEach(([x, y], k) => { see.px[k] = x; see.py[k] = y; });
      for (let j = 0; j < NY; j++) see.mu[j * (NX + 1)] = see.mu[j * (NX + 1) + NX] = 0; for (let i = 0; i < NX; i++) see.mv[i] = see.mv[NY * NX + i] = 0;
      for (const one of HOLES.すきま) hole(one, 2); windows.forEach((on, k) => on && hole(HOLES.窓[k], 2)); if (door) for (const one of HOLES.ドア) hole(one, 2); if (vent) for (const one of HOLES.換気扇) hole(one, 3);
      see.solid.fill(0); for (const [x, y, w, h] of screens) for (let j = Math.max(0, y); j < Math.min(NY, y + h); j++) for (let i = Math.max(0, x); i < Math.min(NX, x + w); i++) see.solid[j * NX + i] = 1;
      see.tout[0] = outside; see.iair[0] = air ? 1 : 0; see.ifan[0] = fan ? 1 : 0;
      if (air) { see.tset[0] = air.want; see.ax[0] = air.x; see.ay[0] = air.y; see.au[0] = Math.cos(air.angle) * 1.6; see.av[0] = Math.sin(air.angle) * 1.6; }
      if (fan) { see.fx[0] = fan.x; see.fy[0] = fan.y; see.fu[0] = Math.cos(fan.angle) * 1.8; see.fv[0] = Math.sin(fan.angle) * 1.8; }
      walls_();
    },
    ready: () => ready_(),
    step(n) { times[0] = n; step_(times.byteOffset); },
    // その場所の、温度と、二酸化炭素と、風の速さ
    feel(x, y) {
      const i = Math.min(NX - 1, Math.max(0, Math.floor(x / DX))); const j = Math.min(NY - 1, Math.max(0, Math.floor(y / DX))); const k = j * NX + i;
      return { heat: see.t[k], co2: see.c[k], wind: Math.hypot(see.u[j * (NX + 1) + i] + see.u[j * (NX + 1) + i + 1], see.v[k] + see.v[k + NX]) / 2 };
    },
  };
}
// 風があたると、涼しく感じる
export const felt = ({ heat, wind }) => heat - 3.2 * Math.sqrt(wind);
