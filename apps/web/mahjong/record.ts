// 成績。このブラウザーの中にだけ残る。
export interface Game { place: number; score: number; winds: 1 | 2 }
const KEY = 'slop-mahjong-record';
const MOST = 1000;

/** おかしな形のものは、数えない */
export function parse(text: string | null): Game[] {
  try {
    const all: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(all) ? all.filter((one): one is Game => [1, 2, 3, 4].includes(one?.place) && Number.isInteger(one.score) && [1, 2].includes(one.winds)).slice(-MOST) : [];
  } catch { return []; }
}
/** 同じ点なら、席の順で上 */
export const placeOf = (scores: readonly number[], seat = 0) => 1 + scores.filter((score, i) => score > scores[seat]! || (score === scores[seat] && i < seat)).length;

export function summary(games: readonly Game[]): string {
  if (!games.length) return '';
  const places = [1, 2, 3, 4].map((place) => games.filter((game) => game.place === place).length);
  const mean = games.reduce((sum, { place }) => sum + place, 0) / games.length;
  const best = Math.max(...games.map(({ score }) => score));
  return `これまで ${games.length} 戦。平均 ${mean.toFixed(2)} 位（${places.map((count, i) => `${i + 1} 位 ${count} 回`).join('、')}）。いちばん多いときで ${best.toLocaleString('ja-JP')} 点。`;
}
export const load = (): Game[] => { try { return parse(localStorage.getItem(KEY)); } catch { return []; } };
export function keep(game: Game): Game[] {
  const games = [...load(), game].slice(-MOST);
  try { localStorage.setItem(KEY, JSON.stringify(games)); } catch { /* 残せなくても遊べる */ }
  return games;
}
export function forget() { try { localStorage.removeItem(KEY); } catch { /* 同上 */ } }
