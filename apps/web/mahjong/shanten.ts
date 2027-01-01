// あと何枚替えればテンパイか（シャンテン数）。0 がテンパイ、-1 があがり。
import { ENDS } from './tiles.ts';

type Shape = [sets: number, partials: number, pair: number];
const memo = new Map<number, Shape[]>();

/** 1 つの色だけを見て、面子、塔子、雀頭の取り方を全部出す。負けている取り方は捨てる */
function shapes(counts: number[], from: number, size: number): Shape[] {
  let key = size;
  for (let i = 0; i < size; i++) key = key * 5 + counts[from + i]!;
  const known = memo.get(key);
  if (known) return known;
  const c = counts.slice(from, from + size);
  const run = size === 9;
  const found = new Map<string, Shape>();
  const walk = (i: number, sets: number, partials: number, pair: number) => {
    while (i < size && !c[i]) i++;
    if (i >= size) { found.set(`${sets},${partials},${pair}`, [sets, partials, pair]); return; }
    const take = (offsets: number[], next: () => void) => {
      if (offsets.some((o) => i + o >= size || c[i + o]! < offsets.filter((p) => p === o).length)) return;
      for (const o of offsets) c[i + o]!--;
      next();
      for (const o of offsets) c[i + o]!++;
    };
    take([0, 0, 0], () => walk(i, sets + 1, partials, pair));
    if (run) take([0, 1, 2], () => walk(i, sets + 1, partials, pair));
    if (!pair) take([0, 0], () => walk(i, sets, partials, 1));
    take([0, 0], () => walk(i, sets, partials + 1, pair));
    if (run) { take([0, 1], () => walk(i, sets, partials + 1, pair)); take([0, 2], () => walk(i, sets, partials + 1, pair)); }
    // 残りは浮き牌。同じ牌をまとめて見送る
    const left = c[i]!;
    c[i] = 0;
    walk(i + 1, sets, partials, pair);
    c[i] = left;
  };
  walk(0, 0, 0, 0);
  const all = [...found.values()];
  const best = all.filter((a) => !all.some((b) => b !== a && b[0] >= a[0] && b[1] >= a[1] && b[2] >= a[2]));
  memo.set(key, best);
  return best;
}

/** melds は、鳴いて（槓して）外に出した面子の数 */
export function standard(counts: number[], melds: number): number {
  let states: Shape[] = [[melds, 0, 0]];
  for (const [from, size] of [[0, 9], [9, 9], [18, 9], [27, 7]] as const) {
    const next = new Map<number, Shape>();
    for (const [s, p, h] of states) for (const [a, b, c] of shapes(counts, from, size)) {
      if (h && c) {
        // 雀頭は 1 つだけ。もう 1 つは、塔子として数える
        next.set((s + a) * 200 + (p + b + 1) * 2 + 1, [s + a, p + b + 1, 1]);
      } else next.set((s + a) * 200 + (p + b) * 2 + h + c, [s + a, p + b, h + c]);
    }
    states = [...next.values()];
  }
  let best = 8;
  for (const [s, p, h] of states) {
    const sets = Math.min(4, s);
    best = Math.min(best, 8 - sets * 2 - Math.min(p, 4 - sets) - h);
  }
  return best;
}

export function sevenPairs(counts: number[]): number {
  let pairs = 0;
  let kinds = 0;
  for (const n of counts) { if (n) kinds++; if (n >= 2) pairs++; }
  return 6 - pairs + Math.max(0, 7 - kinds);
}
export function thirteen(counts: number[]): number {
  let kinds = 0;
  let pair = 0;
  for (const kind of ENDS) { if (counts[kind]) kinds++; if (counts[kind]! >= 2) pair = 1; }
  return 13 - kinds - pair;
}

export const shanten = (counts: number[], melds: number) => melds ? standard(counts, melds) : Math.min(standard(counts, 0), sevenPairs(counts), thirteen(counts));

/** テンパイしている 13 枚（鳴いた分は除く）の、待ち。4 枚使い切った牌は待ちにしない */
export function waits(counts: number[], melds: number): number[] {
  if (shanten(counts, melds) !== 0) return [];
  return Array.from({ length: 34 }, (_, kind) => kind).filter((kind) => {
    if (counts[kind]! >= 4) return false;
    counts[kind]!++;
    const win = shanten(counts, melds) === -1;
    counts[kind]!--;
    return win;
  });
}
