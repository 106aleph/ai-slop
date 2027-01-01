// 式の中で使える関数。日本語の名前でも呼べる。

export type Value = number | string | boolean | null;
/** 計算できなかったこと。セルには code が出る */
export class CellError extends Error {
  constructor(
    readonly code: '#DIV/0!' | '#VALUE!' | '#REF!' | '#NAME?' | '#N/A' | '#NUM!' | '#CYCLE!' | '#SYNTAX!',
    message: string,
  ) {
    super(message);
  }
}
/** 範囲。行ごとに並んでいる */
export type Grid = Value[][];
export type Arg = Value | Grid;
type Lazy = () => Arg;

export function toNumber(value: Value): number {
  if (value === null) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return Number(value);
  const n = value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) throw new CellError('#VALUE!', `「${value}」は、数ではありません`);
  return n;
}
export const toText = (value: Value): string => (value === null ? '' : typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value));
export const toBool = (value: Value): boolean => {
  if (typeof value !== 'string') return Boolean(value);
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  throw new CellError('#VALUE!', `「${value}」は、はい・いいえではありません`);
};
const rank = (v: Value): number => (typeof v === 'boolean' ? 2 : typeof v === 'string' ? 1 : 0);
/** 数 < 文字 < 真偽。文字は大文字と小文字を区別しない */
export function compare(a: Value, b: Value): number {
  if (a === null && b === null) return 0;
  a ??= typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  b ??= typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') [a, b] = [a.toLowerCase(), (b as string).toLowerCase()];
  return a < b! ? -1 : a > b! ? 1 : 0;
}

const single = (arg: Arg): Value => {
  if (!Array.isArray(arg)) return arg;
  if (arg.length === 1 && arg[0]!.length === 1) return arg[0]![0]!;
  throw new CellError('#VALUE!', 'ここには、範囲ではなく 1 つのセルを書きます');
};
const grid = (arg: Arg): Grid => (Array.isArray(arg) ? arg : [[arg]]);
/** 範囲の中の文字は飛ばす。直接書いたものは数にする */
const numbers = (args: Arg[]): number[] => args.flatMap((a) => (Array.isArray(a) ? a.flat().filter((v) => typeof v === 'number') : [toNumber(a)]));
const sum = (values: number[]): number => {
  // 小さい数が消えないように足す（Neumaier）
  let total = 0;
  let lost = 0;
  for (const v of values) {
    const next = total + v;
    lost += Math.abs(total) >= Math.abs(v) ? total - next + v : v - next + total;
    total = next;
  }
  return Number.isFinite(lost) ? total + lost : total;
};
const edge = (all: number[], of: (a: number, b: number) => number): number => (all.length ? all.reduce((x, y) => of(x, y)) : 0);
const finite = (n: number): number => {
  if (!Number.isFinite(n)) throw new CellError('#NUM!', '計算できない数になりました');
  return n;
};
/** 四捨五入。1.005 のように、ちょうど半分が少し欠けている数も、見た目どおりに丸める */
function round(value: number, digits: number, how: (n: number) => number): number {
  const d = Math.trunc(digits);
  if (Math.abs(d) > 20) return d > 0 ? value : 0;
  const scaled = Number(`${Math.abs(value)}e${d}`.replace(/e([+-]?\d+)e([+-]?\d+)$/, (_, a, b) => `e${Number(a) + Number(b)}`));
  const exact = Number(scaled.toPrecision(15));
  return Math.sign(value) * Number(`${how(exact)}e${-d}`.replace(/e([+-]?\d+)e([+-]?\d+)$/, (_, a, b) => `e${Number(a) + Number(b)}`));
}
/** 「>=10」「たぶん*」のような条件 */
export function criterion(rule: Value): (value: Value) => boolean {
  if (typeof rule !== 'string') return (v) => v !== null && compare(v, rule) === 0;
  const [, op = '', rest = ''] = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(rule)!;
  const want: Value = rest.trim() !== '' && Number.isFinite(Number(rest)) ? Number(rest) : rest;
  if (op === '' || op === '=' || op === '<>') {
    let same: (v: Value) => boolean;
    if (typeof want === 'number') same = (v) => v === want || (typeof v === 'string' && v.trim() !== '' && Number(v) === want);
    else {
      const pattern = new RegExp(`^${want.replace(/~([*?~])|[*?]|[\\^$.+()[\]{}|]/g, (m, escaped) => (escaped ? `\\${escaped}` : m === '*' ? '[^]*' : m === '?' ? '[^]' : `\\${m}`))}$`, 'iu');
      same = (v) => pattern.test(toText(v));
    }
    return op === '<>' ? (v) => !same(v) : same;
  }
  return (v) => {
    if (v === null || rank(v) !== rank(want)) return false;
    const c = compare(v, want);
    return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
  };
}
/** 条件に合う場所の、値を集める */
function pick(range: Arg, rule: Arg, values: Arg): Value[] {
  const [where, from, ok] = [grid(range), grid(values), criterion(single(rule))];
  return where.flatMap((row, y) => row.flatMap((v, x) => (ok(v) ? [from[y]?.[x] ?? null] : [])));
}

const DAY = 86400000;
// 1899-12-30 から数えた日数。よくある表計算と同じ
const ZERO_DAY = Date.UTC(1899, 11, 30);
const dateOf = (serial: number): Date => new Date(finite(ZERO_DAY + Math.floor(serial) * DAY));
const today = (now: Date): number => Math.floor((now.getTime() - now.getTimezoneOffset() * 60000 - ZERO_DAY) / DAY);

type Definition = [least: number, most: number, run: (...args: Arg[]) => Arg];
const n = (a: Arg | undefined, other = 0): number => (a === undefined ? other : toNumber(single(a)));
const t = (a: Arg): string => toText(single(a));
const many = 255;

const table: Record<string, Definition> = {
  SUM: [1, many, (...a) => sum(numbers(a))],
  PRODUCT: [1, many, (...a) => numbers(a).reduce((x, y) => x * y, 1)],
  AVERAGE: [1, many, (...a) => divide(sum(numbers(a)), numbers(a).length)],
  MEDIAN: [
    1,
    many,
    (...a) => {
      const all = numbers(a).sort((x, y) => x - y);
      if (!all.length) throw new CellError('#NUM!', '数が 1 つもありません');
      return (all[(all.length - 1) >> 1]! + all[all.length >> 1]!) / 2;
    },
  ],
  MIN: [1, many, (...a) => edge(numbers(a), Math.min)],
  MAX: [1, many, (...a) => edge(numbers(a), Math.max)],
  COUNT: [1, many, (...a) => a.flatMap(grid).flat().filter((v) => typeof v === 'number').length],
  COUNTA: [1, many, (...a) => a.flatMap(grid).flat().filter((v) => v !== null).length],
  COUNTIF: [2, 2, (r, c) => pick(r!, c!, r!).length],
  SUMIF: [2, 3, (r, c, v) => sum(pick(r!, c!, v ?? r!).filter((x) => typeof x === 'number'))],
  AVERAGEIF: [2, 3, (r, c, v) => { const all = pick(r!, c!, v ?? r!).filter((x) => typeof x === 'number'); return divide(sum(all), all.length); }],
  STDEV: [1, many, (...a) => { const all = numbers(a); const mean = divide(sum(all), all.length); return Math.sqrt(divide(sum(all.map((x) => (x - mean) ** 2)), all.length - 1)); }],
  ABS: [1, 1, (a) => Math.abs(n(a))],
  INT: [1, 1, (a) => Math.floor(n(a))],
  SQRT: [1, 1, (a) => Math.sqrt(n(a))],
  LN: [1, 1, (a) => Math.log(n(a))],
  LOG: [1, 2, (a, b) => (b === undefined || n(b) === 10 ? Math.log10(n(a)) : Math.log(n(a)) / Math.log(n(b)))],
  EXP: [1, 1, (a) => Math.exp(n(a))],
  PI: [0, 0, () => Math.PI],
  POWER: [2, 2, (a, b) => n(a) ** n(b)],
  MOD: [2, 2, (a, b) => { const by = n(b); divide(1, by); return ((n(a) % by) + by) % by; }],
  ROUND: [1, 2, (a, d) => round(n(a), n(d), Math.round)],
  ROUNDUP: [1, 2, (a, d) => round(n(a), n(d), Math.ceil)],
  ROUNDDOWN: [1, 2, (a, d) => round(n(a), n(d), Math.floor)],
  AND: [1, many, (...a) => a.flatMap(grid).flat().filter((v) => v !== null).every(toBool)],
  OR: [1, many, (...a) => a.flatMap(grid).flat().filter((v) => v !== null).some(toBool)],
  NOT: [1, 1, (a) => !toBool(single(a!))],
  LEN: [1, 1, (a) => [...t(a!)].length],
  LEFT: [1, 2, (a, k) => [...t(a!)].slice(0, size(n(k, 1))).join('')],
  RIGHT: [1, 2, (a, k) => { const all = [...t(a!)]; return all.slice(Math.max(0, all.length - size(n(k, 1)))).join(''); }],
  MID: [3, 3, (a, from, k) => { const start = size(n(from) - 1); return [...t(a!)].slice(start, start + size(n(k))).join(''); }],
  UPPER: [1, 1, (a) => t(a!).toUpperCase()],
  LOWER: [1, 1, (a) => t(a!).toLowerCase()],
  TRIM: [1, 1, (a) => t(a!).trim().replace(/[ 　]+/g, ' ')],
  CONCAT: [1, many, (...a) => a.flatMap(grid).flat().map(toText).join('')],
  TEXTJOIN: [3, many, (by, skip, ...a) => a.flatMap(grid).flat().map(toText).filter((x) => x !== '' || !toBool(single(skip!))).join(t(by!))],
  SUBSTITUTE: [3, 3, (a, from, to) => (t(from!) === '' ? t(a!) : t(a!).replaceAll(t(from!), () => t(to!)))],
  REPT: [2, 2, (a, k) => { const times = size(n(k)); if (t(a!).length * times > 32767) throw new CellError('#VALUE!', '長すぎます'); return t(a!).repeat(times); }],
  FIND: [2, 3, (what, a, from) => { const all = [...t(a!)]; const start = size(n(from, 1) - 1); const at = all.slice(start).join('').indexOf(t(what!)); if (at < 0) throw new CellError('#VALUE!', `「${t(what!)}」がありません`); return start + [...all.slice(start).join('').slice(0, at)].length + 1; }],
  VALUE: [1, 1, (a) => n(a)],
  ISBLANK: [1, 1, (a) => single(a!) === null],
  ISNUMBER: [1, 1, (a) => typeof single(a!) === 'number'],
  INDEX: [2, 3, (r, y, x) => { const g = grid(r!); const line = g.length === 1 && x === undefined; const v = g[line ? 0 : n(y) - 1]?.[line ? n(y) - 1 : n(x, 1) - 1]; if (v === undefined) throw new CellError('#REF!', '範囲の外です'); return v; }],
  MATCH: [2, 3, (want, r, how) => {
    const all = grid(r!).flat();
    const key = single(want!);
    const mode = n(how, 1);
    const at = mode === 0 ? all.findIndex((v) => v !== null && compare(v, key) === 0) : all.findLastIndex((v) => v !== null && rank(v) === rank(key) && Math.sign(compare(v, key)) !== Math.sign(mode));
    if (at < 0) throw new CellError('#N/A', `「${toText(key)}」が見つかりません`);
    return at + 1;
  }],
  VLOOKUP: [3, 4, (want, r, column, near) => {
    const rows = grid(r!);
    const key = single(want!);
    const row = near === undefined || toBool(single(near)) ? rows.findLast((x) => x[0] !== null && rank(x[0]!) === rank(key) && compare(x[0]!, key) <= 0) : rows.find((x) => x[0] !== null && compare(x[0]!, key) === 0);
    if (!row) throw new CellError('#N/A', `「${toText(key)}」が見つかりません`);
    const v = row[n(column) - 1];
    if (v === undefined) throw new CellError('#REF!', '範囲の外の列です');
    return v;
  }],
  DATE: [3, 3, (y, m, d) => { const at = new Date(0); at.setUTCFullYear(n(y), n(m) - 1, n(d)); return finite((at.getTime() - ZERO_DAY) / DAY); }],
  YEAR: [1, 1, (a) => dateOf(n(a)).getUTCFullYear()],
  MONTH: [1, 1, (a) => dateOf(n(a)).getUTCMonth() + 1],
  DAY: [1, 1, (a) => dateOf(n(a)).getUTCDate()],
  TODAY: [0, 0, () => today(new Date())],
  // ここから下は、ほかの表計算にはない
  // 数のならびを、1 つのセルに入る小さなグラフにする。空いているところは、空ける
  SPARK: [1, many, (...a) => {
    const all = a.flatMap(grid).flat().map((v) => (typeof v === 'number' ? v : null));
    const values = all.filter((v) => v !== null);
    if (!values.length) return '';
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return all.map((v) => (v === null ? ' ' : '▁▂▃▄▅▆▇█'[high === low ? 3 : Math.round(((v - low) / (high - low)) * 7)]!)).join('');
  }],
  KOKI: [0, 1, (a) => dateOf(a === undefined ? today(new Date()) : n(a)).getUTCFullYear() + 660],
  SLOP: [1, 1, (a) => (t(a!).match(/念のため|なお、|以上です|たぶん|重要なのは|いかがでしたか|包括的|シームレス/g) ?? []).length],
};

const ALIASES: Record<string, string> = { 合計: 'SUM', 平均: 'AVERAGE', 最大: 'MAX', 最小: 'MIN', 個数: 'COUNT', もし: 'IF', 四捨五入: 'ROUND', 皇紀: 'KOKI', スロップ: 'SLOP', 今日: 'TODAY', グラフ: 'SPARK', CONCATENATE: 'CONCAT' };

function size(k: number): number {
  if (k < 0) throw new CellError('#VALUE!', '0 より小さい数は使えません');
  return Math.floor(k);
}
export function divide(a: number, b: number): number {
  if (b === 0) throw new CellError('#DIV/0!', '0 では割れません');
  return a / b;
}

export const names = [...Object.keys(table), 'IF', 'IFERROR'].sort();

/** 関数を呼ぶ。IF と IFERROR は、要るほうだけを計算する */
export function call(called: string, args: Lazy[]): Arg {
  const name = ALIASES[called] ?? called;
  const count = (least: number, most: number): void => {
    if (args.length < least || args.length > most) throw new CellError('#VALUE!', `${called} に渡す数は、${least === most ? least : `${least} から ${most}`} 個です`);
  };
  if (name === 'IF') {
    count(2, 3);
    return toBool(single(args[0]!())) ? args[1]!() : (args[2]?.() ?? false);
  }
  if (name === 'IFERROR') {
    count(2, 2);
    try {
      return args[0]!();
    } catch (error) {
      // 回っているときは、ごまかさない
      if (!(error instanceof CellError) || error.code === '#CYCLE!') throw error;
      return args[1]!();
    }
  }
  const found = Object.hasOwn(table, name) ? table[name]! : undefined;
  if (!found) throw new CellError('#NAME?', `「${called}」という関数はありません`);
  count(found[0], found[1]);
  const value = found[2](...args.map((a) => a()));
  return typeof value === 'number' ? finite(value) : value;
}
