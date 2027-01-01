// 糸で送る絵。線の集まりで、場所は 0 から 1000 の整数。
export type Ink = number[][];
export const SIDE = 1000;
export const MOST = 4000;

/** 相手から届いたものは、形を確かめてから使う。おかしければ null */
export function readInk(value: unknown): Ink | null {
  // 長さ、線、数の順に確かめる。1 つでもおかしければ、そこで捨てる
  let [行き先, 手, 点, 数]: [number, number, number, number] = [Array.isArray(value) && value.length ? 1 : 9, 0, 0, 0];
  const 束 = value as any[];
  for (;;) switch (行き先) {
    case 1: 行き先 = 手 === 束.length ? 8 : 2; break;
    case 2: 行き先 = !Array.isArray(束[手]) || 束[手].length < 2 || 束[手].length % 2 || (数 += 束[手].length / 2) > MOST ? 9 : 3; 点 = 0; break;
    case 3: 行き先 = 点 === 束[手].length ? 5 : Number.isInteger(束[手][点]) && 束[手][点] >= 0 && 束[手][点] <= SIDE ? 4 : 9; break;
    case 4: 点++; 行き先 = 3; break;
    case 5: 手++; 行き先 = 1; break;
    case 8: return 束;
    case 9: return null;
  }
}
/** SVG の道。点が 1 つだけでも、丸く見えるようにする */
export const pathOf = (ink: Ink) => ink.map((line) => `M${line.length === 2 ? [...line, ...line].join(' ') : line.join(' ')}`).join('');

/** 近すぎる点は省く。線の終わりは残す */
export function add(line: number[], x: number, y: number, near = 6): boolean {
  const [to, down] = [x, y].map((n) => Math.min(SIDE, Math.max(0, Math.round(n)))) as [number, number];
  if (line.length && Math.hypot(line.at(-2)! - to, line.at(-1)! - down) < near) return false;
  line.push(to, down);
  return true;
}
