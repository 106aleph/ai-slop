// 牌は 0 から 135 の番号。4 枚ずつ同じ種類で、番号を 4 で割ると種類（0 から 33）になる。
export const kindOf = (tile: number) => tile >> 2;
/** 赤い 5。各色に 1 枚ずつ */
export const isRed = (tile: number) => tile === 16 || tile === 52 || tile === 88;
export const suitOf = (kind: number) => Math.floor(kind / 9);
export const numberOf = (kind: number) => (kind % 9) + 1;
export const isHonor = (kind: number) => kind >= 27;
export const isEnd = (kind: number) => isHonor(kind) || kind % 9 === 0 || kind % 9 === 8;
export const ENDS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
export const WINDS = ['東', '南', '西', '北'] as const;

const DIGITS = '一二三四五六七八九';
export const nameOf = (kind: number) => isHonor(kind) ? '東南西北白發中'[kind - 27]! : `${DIGITS[kind % 9]}${'萬筒索'[suitOf(kind)]}`;
export const tileName = (tile: number) => `${isRed(tile) ? '赤' : ''}${nameOf(kindOf(tile))}`;

/** 卓を囲む人数 */
export type Seats = 3 | 4;
/** 抜ける牌（北）。3 人のときだけ */
export const NORTH = 30;
/** その人数で使う牌か。3 人のときは、二萬から八萬を使わない */
export const inUse = (kind: number, seats: Seats) => seats === 4 || kind < 1 || kind > 7;
/** 席から見た、ほかの人のいる向き。1 が右、2 が正面、3 が左。3 人のときは、正面が空く */
export const sideOf = (seat: number, other: number, seats: Seats) => { const far = (other - seat + seats) % seats; return seats === 3 && far === 2 ? 3 : far; };

/** 表示牌の次が、ドラ。3 人のときは、一萬の次が九萬 */
export const doraOf = (kind: number, seats: Seats = 4) => seats === 3 && kind === 0 ? 8 : kind < 27 ? suitOf(kind) * 9 + (kind % 9 + 1) % 9 : kind < 31 ? 27 + (kind - 26) % 4 : 31 + (kind - 30) % 3;

export function countKinds(tiles: Iterable<number>): number[] {
  const counts = new Array<number>(34).fill(0);
  for (const tile of tiles) counts[kindOf(tile)]!++;
  return counts;
}

export type MeldType = 'chi' | 'pon' | 'ankan' | 'minkan' | 'kakan';
export interface Meld { type: MeldType; tiles: number[]; /** 鳴いた牌と、捨てた人。暗槓にはない */ called?: number; from?: number }
/** 鳴いた牌の並び。鳴いた牌は、捨てた人のほうに横向きで置く。加えた 4 枚目は、横向きの牌に重ねる */
export function lay({ type, tiles, called, from }: Meld, seat: number, seats: Seats = 4): { row: number[]; added: number } {
  const rest = tiles.filter((tile) => tile !== called);
  const added = type === 'kakan' ? rest.pop()! : -1;
  if (called !== undefined) rest.splice([0, rest.length, 1, 0][sideOf(seat, from!, seats)]!, 0, called);
  return { row: rest, added };
}
/** 手牌を 2 段に分けるときの、上の段の枚数。ツモのあるときもないときも同じ */
export const topRow = (held: number) => Math.ceil((held - held % 3 + 2) / 2);
export const isKan = ({ type }: Meld) => type === 'ankan' || type === 'minkan' || type === 'kakan';

/** 「123m456p11z」のような書き方を牌にする。0 は赤い 5。テストと見本で使う */
export function parse(text: string): number[] {
  const used = new Set<number>();
  return [...text.replace(/\s/g, '').matchAll(/(\d+)([mpsz])/g)].flatMap(([, digits, suit]) => [...digits!].map((digit) => {
    const base = 'mpsz'.indexOf(suit!) * 9;
    const red = digit === '0';
    const kind = base + (red ? 5 : Number(digit)) - 1;
    const tile = [0, 1, 2, 3].map((i) => kind * 4 + i).find((t) => !used.has(t) && isRed(t) === red);
    if (tile === undefined) throw new Error(`${text} には同じ牌が多すぎます`);
    used.add(tile);
    return tile;
  }));
}
