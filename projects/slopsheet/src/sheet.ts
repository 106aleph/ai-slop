// 表そのもの。1 つのセルが変わったら、そこを使っている式だけを、順番どおりに計算し直す。
import { call, CellError, compare, divide, toNumber, toText, type Arg, type Value } from './functions.ts';
import { cellName, COLUMNS, FormulaError, mapRefs, parse, print, ROWS, shift, type Node, type Ref } from './formula.ts';

type Cell = { input: string; formula: Node | null; problem: string | null; value: Value | CellError };
type Box = { left: number; top: number; right: number; bottom: number };
export type Point = { column: number; row: number };

const keyOf = (column: number, row: number): number => row * COLUMNS + column;
const pointOf = (key: number): Point => ({ column: key % COLUMNS, row: Math.floor(key / COLUMNS) });
const boxOf = (a: Ref, b: Ref): Box => ({ left: Math.min(a.column, b.column), right: Math.max(a.column, b.column), top: Math.min(a.row, b.row), bottom: Math.max(a.row, b.row) });

/** 打たれた文字を、値にする */
export function readInput(input: string): Value {
  if (input === '') return null;
  if (input.startsWith("'")) return input.slice(1); // 文字のまま
  const text = input.trim().normalize('NFKC');
  if (/^[+-]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?(e[+-]?\d+)?%?$/i.test(text) && /\d/.test(text)) {
    const value = Number(text.replace(/[,%]/g, ''));
    if (Number.isFinite(value)) return text.endsWith('%') ? Number(`${value}e-2`.replace(/e([+-]\d+)e-2$/, (_, e) => `e${Number(e) - 2}`)) : value;
  }
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  return input;
}

export class Sheet {
  private cells = new Map<number, Cell>();
  /** このセルを、直接使っている式 */
  private users = new Map<number, Set<number>>();
  /** 範囲で使っている式。範囲は大きいことがあるので、1 つずつは覚えない */
  private ranges = new Map<number, Box[]>();
  private undoStack: Map<number, string>[] = [];
  private redoStack: Map<number, string>[] = [];

  input(column: number, row: number): string {
    return this.cells.get(keyOf(column, row))?.input ?? '';
  }

  value(column: number, row: number): Value | CellError {
    return this.cells.get(keyOf(column, row))?.value ?? null;
  }

  /** 画面に出す文字 */
  text(column: number, row: number): string {
    const value = this.value(column, row);
    if (value instanceof CellError) return value.code;
    if (typeof value !== 'number') return toText(value);
    // 0.1 + 0.2 を 0.30000000000000004 と出さない
    return String(Number(value.toPrecision(12)));
  }

  /** 何か入っている範囲の大きさ */
  size(): { columns: number; rows: number } {
    let [columns, rows] = [0, 0];
    for (const key of this.cells.keys()) {
      const { column, row } = pointOf(key);
      columns = Math.max(columns, column + 1);
      rows = Math.max(rows, row + 1);
    }
    return { columns, rows };
  }

  set(column: number, row: number, input: string): void {
    this.change([[column, row, input]]);
  }

  /** まとめて変える。1 回で元に戻せる */
  change(list: Iterable<[number, number, string]>): void {
    const next = new Map<number, string>();
    for (const [column, row, input] of list) {
      if (column >= 0 && row >= 0 && column < COLUMNS && row < ROWS) next.set(keyOf(column, row), input);
    }
    const before = this.apply(next);
    if (before.size) {
      this.undoStack.push(before);
      this.redoStack = [];
    }
  }

  undo(): Point | undefined {
    return this.travel(this.undoStack, this.redoStack);
  }

  redo(): Point | undefined {
    return this.travel(this.redoStack, this.undoStack);
  }

  private travel(from: Map<number, string>[], to: Map<number, string>[]): Point | undefined {
    const step = from.pop();
    if (!step) return undefined;
    to.push(this.apply(step));
    return pointOf(step.keys().next().value!);
  }

  /** 入れて、計算し直す。変わる前の中身を返す */
  private apply(next: Map<number, string>): Map<number, string> {
    const before = new Map<number, string>();
    for (const [key, input] of next) {
      const old = this.cells.get(key)?.input ?? '';
      if (old === input) continue;
      before.set(key, old);
      this.place(key, input);
    }
    this.recalculate(before.keys());
    return before;
  }

  private place(key: number, input: string): void {
    for (const used of this.singles(this.cells.get(key)?.formula ?? null)) this.users.get(used)?.delete(key);
    this.ranges.delete(key);
    if (input === '') {
      this.cells.delete(key);
      return;
    }
    const cell: Cell = { input, formula: null, problem: null, value: null };
    if (/^[=＝]./.test(input)) {
      try {
        cell.formula = parse(input.slice(1));
      } catch (error) {
        if (!(error instanceof FormulaError)) throw error;
        cell.problem = error.message;
      }
    }
    this.cells.set(key, cell);
    for (const used of this.singles(cell.formula)) {
      let set = this.users.get(used);
      if (!set) this.users.set(used, (set = new Set()));
      set.add(key);
    }
    const boxes: Box[] = [];
    if (cell.formula) mapRefs(cell.formula, (ref) => ref, (from, to) => (boxes.push(boxOf(from, to)), [from, to]));
    if (boxes.length) this.ranges.set(key, boxes);
  }

  private singles(formula: Node | null): Set<number> {
    const found = new Set<number>();
    if (formula) mapRefs(formula, (ref) => (found.add(keyOf(ref.column, ref.row)), ref), (from, to) => [from, to]);
    return found;
  }

  private usersOf(key: number): number[] {
    const { column, row } = pointOf(key);
    const found = [...(this.users.get(key) ?? [])];
    for (const [user, boxes] of this.ranges) {
      if (boxes.some((b) => column >= b.left && column <= b.right && row >= b.top && row <= b.bottom)) found.push(user);
    }
    return found;
  }

  private recalculate(changed: Iterable<number>): void {
    // 影響するセルを集め、「使われる側が先」の順に並べる。輪になっている所は、ひとまとめにする（Tarjan の方法）。
    // 深い表でもあふれないように、再帰はしない
    const index = new Map<number, number>();
    const low = new Map<number, number>();
    const open: number[] = [];
    const isOpen = new Set<number>();
    const groups: { keys: number[]; cycle: boolean }[] = [];
    for (const start of changed) {
      if (index.has(start)) continue;
      const stack: { key: number; users: number[]; next: number }[] = [];
      const enter = (key: number): void => {
        index.set(key, index.size);
        low.set(key, index.get(key)!);
        open.push(key);
        isOpen.add(key);
        stack.push({ key, users: this.usersOf(key), next: 0 });
      };
      enter(start);
      while (stack.length) {
        const top = stack.at(-1)!;
        const user = top.users[top.next++];
        if (user !== undefined) {
          if (!index.has(user)) enter(user);
          else if (isOpen.has(user)) low.set(top.key, Math.min(low.get(top.key)!, index.get(user)!));
          continue;
        }
        stack.pop();
        const parent = stack.at(-1)?.key;
        if (parent !== undefined) low.set(parent, Math.min(low.get(parent)!, low.get(top.key)!));
        if (low.get(top.key) !== index.get(top.key)) continue;
        const keys = open.splice(open.lastIndexOf(top.key));
        for (const key of keys) isOpen.delete(key);
        groups.push({ keys, cycle: keys.length > 1 || top.users.includes(top.key) });
      }
    }
    for (const { keys, cycle } of groups.reverse()) {
      for (const key of keys) {
        const cell = this.cells.get(key);
        if (cell) cell.value = cycle ? new CellError('#CYCLE!', '自分の答えを、自分で使っています') : this.evaluate(cell);
      }
    }
  }

  private evaluate(cell: Cell): Value | CellError {
    if (cell.problem !== null) return new CellError('#SYNTAX!', cell.problem);
    if (!cell.formula) return readInput(cell.input);
    try {
      const value = this.run(cell.formula);
      if (Array.isArray(value)) throw new CellError('#VALUE!', '1 つのセルに、範囲は入りません');
      return value ?? 0;
    } catch (error) {
      if (error instanceof CellError) return error;
      throw error;
    }
  }

  private run(node: Node): Arg {
    const one = (n: Node): Value => {
      const value = this.run(n);
      if (Array.isArray(value)) throw new CellError('#VALUE!', 'ここには、範囲は書けません');
      return value;
    };
    const read = (column: number, row: number): Value => {
      const value = this.value(column, row);
      if (value instanceof CellError) throw value;
      return value;
    };
    switch (node.kind) {
      case 'value':
        return node.value;
      case 'ref':
        if (!node.ref) throw new CellError('#REF!', '使っていたセルが、なくなりました');
        return read(node.ref.column, node.ref.row);
      case 'range': {
        if (!node.from || !node.to) throw new CellError('#REF!', '使っていた範囲が、なくなりました');
        const box = boxOf(node.from, node.to);
        // 何も入っていない下のほうは、読まない
        const bottom = Math.max(box.top, Math.min(box.bottom, this.size().rows - 1));
        return Array.from({ length: bottom - box.top + 1 }, (_, y) => Array.from({ length: box.right - box.left + 1 }, (_, x) => read(box.left + x, box.top + y)));
      }
      case 'unary': {
        const n = toNumber(one(node.of));
        return node.op === '-' ? -n : node.op === '%' ? n / 100 : n;
      }
      case 'call':
        return call(node.name, node.args.map((arg) => () => this.run(arg)));
      case 'binary': {
        const [a, b] = [one(node.left), one(node.right)];
        switch (node.op) {
          case '&':
            return toText(a) + toText(b);
          case '=':
            return compare(a, b) === 0;
          case '<>':
            return compare(a, b) !== 0;
          case '<':
            return compare(a, b) < 0;
          case '>':
            return compare(a, b) > 0;
          case '<=':
            return compare(a, b) <= 0;
          case '>=':
            return compare(a, b) >= 0;
        }
        const [x, y] = [toNumber(a), toNumber(b)];
        const answer = node.op === '+' ? x + y : node.op === '-' ? x - y : node.op === '*' ? x * y : node.op === '/' ? divide(x, y) : x ** y;
        if (!Number.isFinite(answer)) throw new CellError('#NUM!', '計算できない数になりました');
        return answer;
      }
    }
  }

  /** 写したときの中身。式の中の場所を、動いた分だけずらす */
  moved(input: string, columns: number, rows: number): string {
    if (!/^[=＝]./.test(input)) return input;
    try {
      return `=${print(shift(parse(input.slice(1)), columns, rows))}`;
    } catch {
      return input;
    }
  }

  /** 行か列を、ふやす（count > 0）か、へらす（count < 0）。式の中の場所も直す */
  insert(what: 'row' | 'column', at: number, count: number): void {
    const limit = what === 'row' ? ROWS : COLUMNS;
    const move = (i: number): number | null => (i < at ? i : count < 0 && i < at - count ? null : i + count < limit ? i + count : null);
    const one = (ref: Ref): Ref | null => {
      const to = move(ref[what]);
      return to === null ? null : { ...ref, [what]: to };
    };
    const range = (from: Ref, to: Ref): [Ref, Ref] | null => {
      const [a, b] = from[what] <= to[what] ? [from, to] : [to, from];
      // 端だけが消えたら、残ったほうに縮める
      const start = move(a[what]) ?? at;
      const end = move(b[what]) ?? at - 1;
      return start > end ? null : [{ ...a, [what]: start }, { ...b, [what]: end }];
    };
    const next = new Map<number, string>();
    for (const key of this.cells.keys()) next.set(key, '');
    for (const [key, cell] of this.cells) {
      const point = pointOf(key);
      const to = move(point[what]);
      if (to === null) continue;
      const moved = { ...point, [what]: to };
      next.set(keyOf(moved.column, moved.row), cell.formula ? `=${print(mapRefs(cell.formula, one, range))}` : cell.input);
    }
    const before = this.apply(next);
    if (before.size) {
      this.undoStack.push(before);
      this.redoStack = [];
    }
  }

  /** しまうための形 */
  entries(): [string, string][] {
    return [...this.cells].sort(([a], [b]) => a - b).map(([key, cell]) => [cellName(pointOf(key).column, pointOf(key).row), cell.input]);
  }
}
