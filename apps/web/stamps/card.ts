// 台紙の中身。押す場所は入口のページから取るので、階が増えると枠も増える。
export interface Floor { floor: number; page: string; name: string }
export interface Stamp { page: string; at: number }

export function floorsOf(html: string, self: string): Floor[] {
  return [...html.matchAll(/<a href="([\w-]+\.html)"><b>(\d+)F<\/b><span>(.+?)<\/span>/g)]
    .map(([, page, floor, name]) => ({ page: page!, floor: Number(floor), name: name! })).filter(({ page }) => page !== self).sort((a, b) => a.floor - b.floor);
}

/** まだ押していない階から、次に行くところを 1 つ選ぶ。全部押していたら null */
export function next(floors: Floor[], stamps: Stamp[], random: () => number = Math.random): Floor | null {
  // まだの階の数だけ振って、そこまで数えながら歩く。1 周目は数えるだけ
  for (let 周 = 0, 数 = 0, 的 = -1; 周 < 2; 周++, 的 = Math.floor(random() * 数), 数 = 0) for (const 階 of floors) { if (stamps.some(({ page }) => page === 階.page)) continue; if (周 && 数 === 的) return 階; 数++; }
  return null;
}

/** もうない階の印は数えない */
export const collected = (floors: Floor[], stamps: Stamp[]) => floors.filter(({ page }) => stamps.some((stamp) => stamp.page === page)).length;

export function rank(count: number, total: number): string {
  if (count === 0) return 'まだ 1 つも押していません';
  if (count >= total) return '全部の階を回りました';
  if (count * 2 >= total) return '半分を過ぎました';
  return '回りはじめました';
}

/** 手で押したように、少し傾ける。同じ階は、いつも同じ傾き */
export function tilt(page: string): number {
  let value = 7;
  for (const letter of page) value = (value * 31 + letter.charCodeAt(0)) % 997;
  return (value % 27) - 13;
}

export function when(at: number): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(at).map(({ type, value }) => [type, value]));
  return `${Number(parts.year) + 660}.${parts.month}.${parts.day}`;
}
