// Agda の関数を、ふつうの数で使えるようにする
import agda from 'jAgda.Ishi';

const { Nat, Bit, Bits, Heaps } = agda;
export const MOST = 15;
const WIDTH = [0, 0, 0, 0].reduce((n) => Nat.suc(n), Nat.zero);
const heap = (n) => agda.pack(WIDTH)([8, 4, 2, 1].reduceRight((rest, k) => Bits.next(n & k ? Bit.i : Bit.o)(rest), Bits.stop));
const heaps = (piles) => piles.reduceRight((rest, n) => Heaps['_∷_'](heap(n))(rest), Heaps.end);

// Agda のデータは、形ごとの関数を渡すと開ける。渡し方は、Agda の版によって、順番か、名前か
const open = (data, ways) => data(Object.assign(Object.values(ways), ways));
const count = (bits, sum = 0) => open(bits, { stop: () => sum, next: (bit, rest) => count(rest, sum * 2 + open(bit, { o: () => 0, i: () => 1 })) });
const list = (piles) => open(piles, { done: () => [], pile: (bits, rest) => [count(bits), ...list(rest)] });

// 機械の手。次の形を返す。勝てない形なら undefined
export function answer(piles) {
  if (piles.some((n) => !Number.isInteger(n) || n < 0 || n > MOST)) throw new RangeError('山は、0 個から 15 個まで');
  return open(agda.turn(WIDTH)(heaps(piles)), { quit: () => undefined, move: (next) => list(next) });
}
// 定理のとおりの判定。true なら、次の人が勝てる
export const theorem = (piles) => open(agda.theorem(WIDTH)(heaps(piles)), { left: () => true, right: () => false });
// けたごとの合計
export const total = (piles) => count(agda.sum(WIDTH)(heaps(piles)));
