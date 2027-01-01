// 糸で送る絵。線の集まりで、場所は 0 から 1000 の整数。
export type Ink = number[][];
export const SIDE = 1000;
export const MOST = 4000;

/** 相手から届いたものは、形を確かめてから使う。おかしければ null */
export function readInk(value: unknown): Ink | null {
  if (!Array.isArray(value) || !value.length) return null;
  let count = 0;
  for (const line of value as unknown[]) {
    if (!Array.isArray(line) || line.length < 2 || line.length % 2) return null;
    count += line.length / 2;
    if (count > MOST || !line.every((n) => Number.isInteger(n) && n >= 0 && n <= SIDE)) return null;
  }
  return value as Ink;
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
