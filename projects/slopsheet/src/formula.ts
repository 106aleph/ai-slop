// 式を読んで、木にする。木から式にも戻せる（行や列を動かしたときに書き直すため）。

export type Ref = { column: number; row: number; fixColumn: boolean; fixRow: boolean };
export type Node =
  | { kind: 'value'; value: number | string | boolean }
  | { kind: 'ref'; ref: Ref | null }
  | { kind: 'range'; from: Ref | null; to: Ref | null }
  | { kind: 'unary'; op: '-' | '+' | '%'; of: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node }
  | { kind: 'call'; name: string; args: Node[] };

export const COLUMNS = 702; // ZZ まで
export const ROWS = 10000;

export class FormulaError extends Error {}

export function columnName(column: number): string {
  let name = '';
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export const cellName = (column: number, row: number): string => columnName(column) + (row + 1);

function readRef(text: string): Ref | undefined {
  const m = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})$/.exec(text);
  if (!m) return undefined;
  const column = [...m[2]!.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const row = Number(m[4]) - 1;
  return column < COLUMNS && row < ROWS ? { column, row, fixColumn: m[1] === '$', fixRow: m[3] === '$' } : undefined;
}

const TOKEN = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|"((?:[^"]|"")*)"|(#REF!)|(\$?[A-Za-z]{1,3}\$?\d+(?![\w(]))|([\p{L}_][\p{L}\p{N}_.ー]*)|(<=|>=|<>|[-+*/^&=<>(),:%]))/uy;
type Token = { type: 'number' | 'string' | 'bad' | 'ref' | 'name' | 'op' | 'end'; text: string };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const text = source.trimEnd();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) throw new FormulaError(`「${text.slice(at).trim().slice(0, 8)}」が読めません`);
    const type = (['number', 'string', 'bad', 'ref', 'name', 'op'] as const)[m.slice(1).findIndex((part) => part !== undefined)]!;
    tokens.push({ type, text: m.slice(1).find((part) => part !== undefined)! });
  }
  tokens.push({ type: 'end', text: '' });
  return tokens;
}

// 強さ。^ だけは、ほかと同じく左から（よくある表計算と同じ）
const POWER: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

export function parse(source: string): Node {
  // 全角で書いても通るようにする。ただし、文字列の中はそのまま
  const narrow = source.replace(/"(?:[^"]|"")*"|[！-～]/g, (c) => (c.length > 1 || c === '"' ? c : String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
  const tokens = tokenize(narrow);
  let at = 0;
  let depth = 0;
  const peek = (): Token => tokens[at]!;
  const eat = (text: string): boolean => peek().type === 'op' && peek().text === text && !!++at;
  const need = (text: string): void => {
    if (!eat(text)) throw new FormulaError(peek().type === 'end' ? `「${text}」が足りません` : `「${text}」のはずが、「${peek().text}」があります`);
  };
  const refOf = (token: Token): Ref | null => {
    if (token.type === 'bad') return null;
    const ref = readRef(token.text);
    if (!ref) throw new FormulaError(`「${token.text}」は、表の外です`);
    return ref;
  };

  const expression = (least: number): Node => {
    if (++depth > 200) throw new FormulaError('式が深すぎます');
    let left = unary();
    for (;;) {
      const { type, text } = peek();
      const power = type === 'op' ? (POWER[text] ?? 0) : 0;
      if (!power || power <= least) break;
      at++;
      left = { kind: 'binary', op: text, left, right: expression(power) };
    }
    depth--;
    return left;
  };
  const unary = (): Node => {
    if (++depth > 200) throw new FormulaError('式が深すぎます');
    let node: Node;
    if (eat('-')) node = { kind: 'unary', op: '-', of: unary() };
    else if (eat('+')) node = { kind: 'unary', op: '+', of: unary() };
    else node = primary();
    depth--;
    while (eat('%')) node = { kind: 'unary', op: '%', of: node };
    return node;
  };
  const primary = (): Node => {
    const token = tokens[at++]!;
    switch (token.type) {
      case 'number':
        return { kind: 'value', value: Number(token.text) };
      case 'string':
        return { kind: 'value', value: token.text.replaceAll('""', '"') };
      case 'bad':
      case 'ref': {
        const from = refOf(token);
        if (!eat(':')) return { kind: 'ref', ref: from };
        const end = tokens[at++]!;
        if (end.type !== 'ref' && end.type !== 'bad') throw new FormulaError('「:」の後ろは、A1 のような場所です');
        return { kind: 'range', from, to: refOf(end) };
      }
      case 'name': {
        const name = token.text.toUpperCase();
        if (!eat('(')) {
          if (name === 'TRUE' || name === '真') return { kind: 'value', value: true };
          if (name === 'FALSE' || name === '偽') return { kind: 'value', value: false };
          throw new FormulaError(`「${token.text}」がわかりません。文字なら "${token.text}" と書きます`);
        }
        const args: Node[] = [];
        if (!eat(')')) {
          do args.push(expression(0));
          while (eat(','));
          need(')');
        }
        return { kind: 'call', name, args };
      }
      case 'op':
        if (token.text === '(') {
          const inside = expression(0);
          need(')');
          return inside;
        }
    }
    throw new FormulaError(token.type === 'end' ? '式が途中で終わっています' : `「${token.text}」の前に、何か足りません`);
  };

  const tree = expression(0);
  if (peek().type !== 'end') throw new FormulaError(`「${peek().text}」が余っています`);
  return tree;
}

const printRef = (ref: Ref | null): string => (ref ? `${ref.fixColumn ? '$' : ''}${columnName(ref.column)}${ref.fixRow ? '$' : ''}${ref.row + 1}` : '#REF!');

/** 木を式に戻す。かっこは、要るところだけ */
export function print(node: Node): string {
  const strength = (n: Node): number => (n.kind === 'binary' ? POWER[n.op]! : n.kind === 'unary' ? (n.op === '%' ? 7 : 6) : 9);
  const wrap = (n: Node, least: number): string => (strength(n) < least ? `(${print(n)})` : print(n));
  switch (node.kind) {
    case 'value':
      return typeof node.value === 'string' ? `"${node.value.replaceAll('"', '""')}"` : typeof node.value === 'boolean' ? String(node.value).toUpperCase() : String(node.value);
    case 'ref':
      return printRef(node.ref);
    case 'range':
      return `${printRef(node.from)}:${printRef(node.to)}`;
    case 'unary':
      return node.op === '%' ? `${wrap(node.of, 7)}%` : node.op + wrap(node.of, 6);
    case 'binary':
      return wrap(node.left, POWER[node.op]!) + node.op + wrap(node.right, POWER[node.op]! + 1);
    case 'call':
      return `${node.name}(${node.args.map(print).join(',')})`;
  }
}

/** 場所を全部、書きかえる */
export function mapRefs(node: Node, one: (ref: Ref) => Ref | null, range: (from: Ref, to: Ref) => [Ref, Ref] | null): Node {
  const go = (n: Node): Node => mapRefs(n, one, range);
  switch (node.kind) {
    case 'value':
      return node;
    case 'ref':
      return { ...node, ref: node.ref && one(node.ref) };
    case 'range': {
      const moved = node.from && node.to ? range(node.from, node.to) : null;
      return { ...node, from: moved?.[0] ?? null, to: moved?.[1] ?? null };
    }
    case 'unary':
      return { ...node, of: go(node.of) };
    case 'binary':
      return { ...node, left: go(node.left), right: go(node.right) };
    case 'call':
      return { ...node, args: node.args.map(go) };
  }
}

/** 写したときのずらし方。$ のついたほうは動かない */
export function shift(node: Node, columns: number, rows: number): Node {
  const one = (ref: Ref): Ref | null => {
    const column = ref.fixColumn ? ref.column : ref.column + columns;
    const row = ref.fixRow ? ref.row : ref.row + rows;
    return column < 0 || row < 0 || column >= COLUMNS || row >= ROWS ? null : { ...ref, column, row };
  };
  return mapRefs(node, one, (from, to) => {
    const [a, b] = [one(from), one(to)];
    return a && b ? [a, b] : null;
  });
}
