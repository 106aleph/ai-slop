// 役と点数。一般的なルール（後付けあり、連風牌の雀頭は 4 符）。赤、喰いタン、一発と裏ドラは、rules で外せる。
import { STANDARD, type Rules } from './rules.ts';
import { countKinds, doraOf, ENDS, isEnd, isHonor, isKan, isRed, kindOf, NORTH, suitOf, type Meld, type Seats } from './tiles.ts';

export interface Win {
  /** 手の中の牌。あがった牌も入れる */
  hand: number[];
  melds: Meld[];
  tile: number;
  tsumo: boolean;
  /** 0 から 3。場風と自風 */
  round: number;
  seat: number;
  riichi?: 0 | 1 | 2;
  ippatsu?: boolean;
  rinshan?: boolean;
  chankan?: boolean;
  last?: boolean;
  /** 誰も鳴いていない最初の 1 巡でツモった */
  first?: boolean;
  /** めくれている表示牌 */
  indicators?: number[];
  under?: number[];
  /** 3 人なら、萬子のドラの数え方が変わる */
  seats?: Seats;
  /** 抜いた北の枚数 */
  norths?: number;
  /** 書いていなければ、いつものルール */
  rules?: Rules;
}
export interface Yaku { name: string; han: number }
export interface Score { yaku: Yaku[]; han: number; fu: number; yakuman: number; /** もとになる点。子のロンは 4 倍、親のロンは 6 倍 */ basic: number; title: string }

interface Part { kind: number; run: boolean; open: boolean; kan: boolean }

/** 雀頭 1 つと面子の、分け方全部 */
function split(counts: number[]): { pair: number; parts: Part[] }[] {
  const c = [...counts];
  const found: { pair: number; parts: Part[] }[] = [];
  const walk = (kind: number, pair: number, parts: Part[]) => {
    while (kind < 34 && !c[kind]) kind++;
    if (kind === 34) { if (pair >= 0) found.push({ pair, parts }); return; }
    if (c[kind]! >= 3) { c[kind]! -= 3; walk(kind, pair, [...parts, { kind, run: false, open: false, kan: false }]); c[kind]! += 3; }
    if (kind < 27 && kind % 9 < 7 && c[kind + 1] && c[kind + 2]) {
      for (const i of [0, 1, 2]) c[kind + i]!--;
      walk(kind, pair, [...parts, { kind, run: true, open: false, kan: false }]);
      for (const i of [0, 1, 2]) c[kind + i]!++;
    }
    if (pair < 0 && c[kind]! >= 2) { c[kind]! -= 2; walk(kind, kind, parts); c[kind]! += 2; }
  };
  walk(0, -1, []);
  return found;
}

const LIMITS: [han: number, basic: number, title: string][] = [[13, 8000, '数え役満'], [11, 6000, '三倍満'], [8, 4000, '倍満'], [6, 3000, '跳満'], [5, 2000, '満貫']];

/** いちばん高くなる取り方の点数。役がなければ null */
export function evaluate(win: Win): Score | null {
  const rules = win.rules ?? STANDARD;
  const closed = win.melds.every(({ type }) => type === 'ankan');
  const counts = countKinds(win.hand);
  const won = kindOf(win.tile);
  const tiles = [...win.hand, ...win.melds.flatMap((meld) => meld.tiles)];
  const kinds = [...new Set(tiles.map(kindOf))];
  const melded: Part[] = win.melds.map((meld) => ({ kind: Math.min(...meld.tiles.map(kindOf)), run: meld.type === 'chi', open: meld.type !== 'ankan', kan: isKan(meld) }));

  const lucky: Yaku[] = [];
  const add = (list: Yaku[], when: unknown, name: string, han: number) => { if (when) list.push({ name, han }); };
  add(lucky, win.riichi === 1, '立直', 1);
  add(lucky, win.riichi === 2, 'ダブル立直', 2);
  add(lucky, win.riichi && win.ippatsu && rules.lucky, '一発', 1);
  add(lucky, closed && win.tsumo, '門前清自摸和', 1);
  add(lucky, win.rinshan, '嶺上開花', 1);
  add(lucky, win.chankan, '槍槓', 1);
  add(lucky, win.last && win.tsumo && !win.rinshan, '海底撈月', 1);
  add(lucky, win.last && !win.tsumo, '河底撈魚', 1);
  add(lucky, (closed || rules.tanyao) && kinds.every((kind) => !isEnd(kind)), '断幺九', 1);
  const suits = new Set(kinds.filter((kind) => !isHonor(kind)).map(suitOf));
  const honors = kinds.some(isHonor);
  const oneSuit = suits.size === 1;
  add(lucky, oneSuit && honors, '混一色', closed ? 3 : 2);
  add(lucky, oneSuit && !honors, '清一色', closed ? 6 : 5);
  add(lucky, kinds.every(isEnd) && honors && suits.size, '混老頭', 2);

  const great: Yaku[] = [];
  add(great, win.first && win.seat === 0, '天和', 1);
  add(great, win.first && win.seat !== 0, '地和', 1);
  add(great, !suits.size, '字一色', 1);
  add(great, !honors && kinds.every(isEnd), '清老頭', 1);
  add(great, kinds.every((kind) => [19, 20, 21, 23, 25, 32].includes(kind)), '緑一色', 1);

  const dora: Yaku[] = [];
  const norths = win.norths ?? 0;
  // 抜いた北は、それだけでドラ。北がドラの表示なら、その分も重なる
  const hits = (indicators: number[] = []) => indicators.map((tile) => doraOf(kindOf(tile), win.seats)).reduce((sum, kind) => sum + tiles.filter((t) => kindOf(t) === kind).length + (kind === NORTH ? norths : 0), 0);
  const count = (name: string, n: number) => add(dora, n, name, n);
  count('ドラ', hits(win.indicators));
  count('抜きドラ', norths);
  count('赤ドラ', rules.reds ? tiles.filter(isRed).length : 0);
  count('裏ドラ', win.riichi && rules.lucky ? hits(win.under) : 0);

  let best: Score | null = null;
  const offer = (yaku: Yaku[], yakuman: Yaku[], fu: number) => {
    let score: Score;
    if (yakuman.length) score = { yaku: yakuman, han: 0, fu: 0, yakuman: yakuman.length, basic: 8000 * yakuman.length, title: yakuman.length > 1 ? `${yakuman.length} 倍役満` : '役満' };
    else {
      if (!yaku.length) return;
      const list = [...yaku, ...dora];
      const han = list.reduce((sum, one) => sum + one.han, 0);
      const limit = LIMITS.find(([least]) => han >= least);
      const plain = fu * 2 ** (han + 2);
      const [, basic, title] = limit ?? (plain >= 2000 ? [0, 2000, '満貫'] : [0, plain, '']);
      score = { yaku: list, han, fu, yakuman: 0, basic, title };
    }
    if (!best || score.basic > best.basic || (score.basic === best.basic && !best.yakuman && (score.yakuman || score.han > best.han || (score.han === best.han && score.fu > best.fu)))) best = score;
  };

  if (closed && !win.melds.length) {
    if (ENDS.every((kind) => counts[kind]) && kinds.every(isEnd)) offer([], [...great.filter(({ name }) => name === '天和' || name === '地和'), { name: '国士無双', han: 1 }], 0);
    if (counts.every((n) => n === 0 || n === 2)) offer([...lucky, { name: '七対子', han: 2 }], great, 25);
  }

  for (const { pair, parts } of split(counts)) {
    if (parts.length + melded.length !== 4) continue;
    // あがった牌が、どこに入ったことにするか
    const places = [...parts.keys()].filter((i) => { const { kind, run } = parts[i]!; return run ? won >= kind && won <= kind + 2 && suitOf(won) === suitOf(kind) : won === kind; });
    if (pair === won) places.push(-1);
    for (const place of places) {
      const sets = [...parts.map((part, i) => i === place && !win.tsumo ? { ...part, open: true } : part), ...melded];
      const runs = sets.filter(({ run }) => run);
      const same = sets.filter(({ run }) => !run);
      const hidden = same.filter(({ open }) => !open).length;
      const has = (kind: number) => same.some((set) => set.kind === kind);
      const part = place < 0 ? null : parts[place]!;
      const wait = !part ? 'single' : !part.run ? 'pairs' : won === part.kind + 1 ? 'middle' : (won === part.kind && won % 9 === 6) || (won === part.kind + 2 && won % 9 === 2) ? 'edge' : 'open';
      const valued = (kind: number) => (kind >= 31 ? 1 : 0) + (kind === 27 + win.round ? 1 : 0) + (kind === 27 + win.seat ? 1 : 0);
      const flat = closed && runs.length === 4 && !valued(pair) && wait === 'open';

      const big = [...great];
      add(big, hidden === 4, '四暗刻', 1);
      add(big, [31, 32, 33].every(has), '大三元', 1);
      const winds = [27, 28, 29, 30].filter(has).length;
      add(big, winds === 4, '大四喜', 1);
      add(big, winds === 3 && pair >= 27 && pair <= 30, '小四喜', 1);
      add(big, same.filter(({ kan }) => kan).length === 4, '四槓子', 1);
      const base = Math.floor(pair / 9) * 9;
      add(big, closed && !win.melds.length && oneSuit && !honors && [3, 1, 1, 1, 1, 1, 1, 1, 3].every((n, i) => counts[base + i]! >= n), '九蓮宝燈', 1);

      const yaku = [...lucky];
      add(yaku, flat, '平和', 1);
      for (const [i, name] of ['白', '發', '中'].entries()) add(yaku, has(31 + i), `役牌 ${name}`, 1);
      add(yaku, has(27 + win.round), `場風 ${'東南西北'[win.round]}`, 1);
      add(yaku, has(27 + win.seat), `自風 ${'東南西北'[win.seat]}`, 1);
      const starts = runs.map(({ kind }) => kind);
      const twins = closed ? [...new Set(starts)].reduce((sum, kind) => sum + Math.floor(starts.filter((k) => k === kind).length / 2), 0) : 0;
      add(yaku, twins === 1, '一盃口', 1);
      add(yaku, twins === 2, '二盃口', 3);
      const three = (list: number[]) => list.some((kind) => kind < 9 && list.includes(kind + 9) && list.includes(kind + 18));
      add(yaku, three(starts), '三色同順', closed ? 2 : 1);
      add(yaku, three(same.map(({ kind }) => kind)), '三色同刻', 2);
      add(yaku, [0, 9, 18].some((k) => [0, 3, 6].every((i) => starts.includes(k + i))), '一気通貫', closed ? 2 : 1);
      add(yaku, same.length === 4, '対々和', 2);
      add(yaku, hidden === 3, '三暗刻', 2);
      add(yaku, same.filter(({ kan }) => kan).length === 3, '三槓子', 2);
      add(yaku, [31, 32, 33].filter(has).length === 2 && pair >= 31, '小三元', 2);
      const edges = runs.length > 0 && isEnd(pair) && sets.every(({ kind, run }) => run ? isEnd(kind) || isEnd(kind + 2) : isEnd(kind));
      add(yaku, edges && honors, '混全帯幺九', closed ? 2 : 1);
      add(yaku, edges && !honors, '純全帯幺九', closed ? 3 : 2);

      let fu = 20;
      for (const { kind, open, kan } of same) fu += (isEnd(kind) ? 8 : 4) / (open ? 2 : 1) * (kan ? 4 : 1);
      fu += 2 * valued(pair);
      if (['single', 'middle', 'edge'].includes(wait)) fu += 2;
      if (win.tsumo) fu += flat ? 0 : 2;
      else if (closed) fu += 10;
      // 鳴いて平和の形になったときも 30 符
      offer(yaku, big, !flat && fu === 20 ? 30 : Math.ceil(fu / 10) * 10);
    }
  }
  return best;
}

/** 順位の順に並べた席。同じ点なら、起家（spin）に近いほうが上 */
export function rankOf(scores: readonly number[], spin: number): number[] { const far = (seat: number) => (seat - spin + scores.length) % scores.length; return [...scores.keys()].sort((a, b) => scores[b]! - scores[a]! || far(a) - far(b)); }
/** 最後の成績。30,000 点（3 人なら 40,000 点）を引いて、五捨六入する。端数と、はじめに預けた分は、トップのもの */
export function finals(scores: readonly number[]): number[] {
  const top = scores.indexOf(Math.max(...scores));
  const goal = scores.length === 3 ? 40000 : 30000;
  const list = scores.map((score) => Math.sign(score - goal) * Math.floor((Math.abs(score - goal) / 100 + 4) / 10));
  list[top] = -list.reduce((sum, one, seat) => seat === top ? sum : sum + one, 0);
  return list;
}

const up = (points: number) => Math.ceil(points / 100) * 100;
/** それぞれが払う点。ロンなら all は 0 */
export function payments(basic: number, dealer: boolean, tsumo: boolean): { ron: number; dealer: number; others: number } {
  if (!tsumo) return { ron: up(basic * (dealer ? 6 : 4)), dealer: 0, others: 0 };
  return { ron: 0, dealer: dealer ? 0 : up(basic * 2), others: up(basic * (dealer ? 2 : 1)) };
}
