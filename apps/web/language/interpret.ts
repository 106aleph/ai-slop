// スロップ語を 1 手ずつ動かす。終わらないプログラムも止められるよう、ジェネレーターにしてある。
export type Value = number | string | Value[];
type Line = { line: number };
export type Node = { type: string } & Partial<Line> & Record<string, any>;
export type Event = { type: 'say'; text: string } | { type: 'step'; line: number } | { type: 'ask'; text: string };
export interface Result { steps: number; sorry: number; someday: number; skipped: number }

export class SlopError extends Error {
  line: number;
  constructor(message: string, line: number) { super(message); this.line = line; }
}
class Break { line: number; constructor(line: number) { this.line = line; } }
class Return { value: Value; line: number; constructor(value: Value, line: number) { this.value = value; this.line = line; } }

const DEEP = 200;
const LONG = 10_000;

export const show = (value: Value): string => Array.isArray(value) ? value.map(show).join('、') : typeof value === 'number' ? String(Number(value.toPrecision(12))) : value;

export function* run(program: Node[], random: () => number = Math.random): Generator<Event, Result> {
  const globals = new Map<string, Value>();
  const procedures = new Map<string, Node>();
  const later: { body: Node[]; scope: Map<string, Value> }[] = [];
  const result: Result = { steps: 0, sorry: 0, someday: 0, skipped: 0 };

  const number = (value: Value, line: number) => { if (typeof value !== 'number') throw new SlopError(`「${show(value)}」は数ではありません`, line); return value; };
  const list = (value: Value) => Array.isArray(value) ? value : [value];
  const count = (value: Value, line: number) => { const n = number(value, line); if (n < 0) throw new SlopError('マイナス回は、できません', line); return Math.floor(n); };
  const short = (text: string, line: number) => { if (text.length > LONG) throw new SlopError('言葉が長くなりすぎました', line); return text; };

  function* value(node: Node, scope: Map<string, Value>, depth: number): Generator<Event, Value> {
    const line = node.line ?? 0;
    switch (node.type) {
      case 'value': return node.value;
      case 'name': {
        const found = scope.get(node.name) ?? globals.get(node.name);
        if (found === undefined) throw new SlopError(`「${node.name}」が何か、まだ決まっていません`, line);
        return found;
      }
      case 'list': { const items: Value[] = []; for (const item of node.items) items.push(yield* value(item, scope, depth)); return items; }
      case 'join': return short(show(yield* value(node.left, scope, depth)) + show(yield* value(node.right, scope, depth)), line);
      case 'calc': {
        const left = number(yield* value(node.left, scope, depth), line);
        const right = number(yield* value(node.right, scope, depth), line);
        if ((node.op === '/' || node.op === '%') && right === 0) throw new SlopError('0 では割れません', line);
        const answer = node.op === '+' ? left + right : node.op === '-' ? left - right : node.op === '*' ? left * right : node.op === '/' ? left / right : left % right;
        if (!Number.isFinite(answer)) throw new SlopError('数が大きくなりすぎました', line);
        return answer;
      }
      case 'ask': {
        // 返事は、next() に渡してもらう。数なら、数として受け取る
        let [行き先, 手]: [number, any] = [1, node.of];
        for (;;) switch (行き先) {
          case 1: 手 = show(yield* value(手, scope, depth)); 行き先 = 3; break;
          case 2: 手 = String(手 ?? '').normalize('NFKC').trim(); 行き先 = /^-?\d+(\.\d+)?$/.test(手) ? 4 : 5; break;
          case 3: 手 = yield { type: 'ask', text: 手 }; 行き先 = 2; break;
          case 4: return Number(手);
          case 5: return short(手, line);
        }
      }
      case 'any': { const items = list(yield* value(node.of, scope, depth)); return items[Math.floor(random() * items.length)]!; }
      case 'made': {
        let [行き先, 手, 束]: [number, any, any] = [1, 0, yield* value(node.of, scope, depth)];
        for (;;) switch (行き先) {
          case 1: 行き先 = node.way === 'さかさま' ? (Array.isArray(束) ? 6 : 7) : node.way === '合計' ? 2 : 4; 束 = 行き先 === 7 ? [...show(束)] : [...list(束)]; break;
          case 2: 行き先 = 束.length ? 3 : 9; break;
          case 3: 手 += number(束.shift(), line); 行き先 = 2; break;
          // 全部が数なら数の順、ひとつでも言葉があれば、言葉の順。手は、もう合計ではない
          case 4: 手 = 束.every((一: Value) => typeof 一 === 'number') ? (一: any) => 一 : (一: any) => show(一); 行き先 = 5; break;
          case 5: 束.sort((a: any, b: any) => (手(a) < 手(b) ? -1 : 手(a) > 手(b) ? 1 : 0)); 行き先 = node.way === '小さい順' ? 8 : 6; break;
          case 6: 束.reverse(); 行き先 = 8; break;
          case 7: return 束.reverse().join('');
          case 8: return 束;
          case 9: return 手;
        }
      }
      case 'count': { const of = yield* value(node.of, scope, depth); return typeof of === 'string' ? [...of].length : list(of).length; }
      case 'at': {
        const items = list(yield* value(node.of, scope, depth));
        const index = number(yield* value(node.index, scope, depth), line);
        const item = items[index - 1];
        if (item === undefined) throw new SlopError(`${show(index)} 番目は、ありません（全部で ${items.length}）`, line);
        return item;
      }
      case 'call': {
        const procedure = procedures.get(node.name);
        if (!procedure) throw new SlopError(`「${node.name}」という手順は、ありません`, line);
        if (procedure.args.length !== node.args.length) throw new SlopError(`「${node.name}」に渡すものは ${procedure.args.length} つです`, line);
        if (depth >= DEEP) throw new SlopError(`「${node.name}」が自分を呼びすぎています`, line);
        const inner = new Map<string, Value>();
        for (const [i, arg] of node.args.entries()) inner.set(procedure.args[i], yield* value(arg, scope, depth));
        try { yield* block(procedure.body, inner, depth + 1); } catch (thrown) { if (thrown instanceof Return) return thrown.value; throw thrown; }
        return '';
      }
      default: throw new SlopError('計算できません', line);
    }
  }

  function* test(node: Node, scope: Map<string, Value>, depth: number): Generator<Event, boolean> {
    if (node.type === 'and') return (yield* test(node.left, scope, depth)) && (yield* test(node.right, scope, depth));
    if (node.type === 'or') return (yield* test(node.left, scope, depth)) || (yield* test(node.right, scope, depth));
    const line = node.line ?? 0;
    const left = yield* value(node.left, scope, depth);
    const right = yield* value(node.right, scope, depth);
    if (node.op === 'と同じ') return show(left) === show(right);
    if (node.op === 'と違う') return show(left) !== show(right);
    const [a, b] = [number(left, line), number(right, line)];
    if (node.op === 'で割り切れる') { if (b === 0) throw new SlopError('0 では割れません', line); return a % b === 0; }
    return node.op === 'より大きい' ? a > b : node.op === 'より小さい' ? a < b : node.op === '以上' ? a >= b : a <= b;
  }

  function* loop(body: Node[], scope: Map<string, Value>, depth: number): Generator<Event, boolean> {
    try { yield* block(body, scope, depth); return true; } catch (thrown) { if (thrown instanceof Break) return false; throw thrown; }
  }

  function* block(body: Node[], scope: Map<string, Value>, depth: number): Generator<Event, void> {
    for (const node of body) {
      const line = node.line ?? 0;
      result.steps++;
      yield { type: 'step', line };
      switch (node.type) {
        // 手順の中で決めたものは、外に出ない。外にあるものは、書き換えられる
        case 'set': { const set = yield* value(node.value, scope, depth); (!scope.has(node.name) && globals.has(node.name) ? globals : scope).set(node.name, set); break; }
        case 'say': yield { type: 'say', text: show(yield* value(node.value, scope, depth)) }; break;
        case 'if': yield* block((yield* test(node.test, scope, depth)) ? node.body : node.other, scope, depth); break;
        case 'times': { const n = count(yield* value(node.count, scope, depth), line); for (let i = 0; i < n; i++) { yield { type: 'step', line }; if (!(yield* loop(node.body, scope, depth))) break; } break; }
        case 'while': while (node.test === null || (yield* test(node.test, scope, depth))) { yield { type: 'step', line }; if (!(yield* loop(node.body, scope, depth))) break; } break;
        case 'each': for (const item of list(yield* value(node.list, scope, depth))) { scope.set(node.item, item); if (!(yield* loop(node.body, scope, depth))) break; } break;
        case 'maybe': if (random() < 0.5) yield* block(node.body, scope, depth); else result.skipped++; break;
        case 'twice': yield* block(node.body, scope, depth); yield* block(node.body, scope, depth); break;
        case 'later': later.push({ body: node.body, scope }); break;
        case 'never': result.someday++; break;
        case 'sorry': result.sorry++; break;
        case 'try': try { yield* block(node.body, scope, depth); } catch (thrown) { if (!(thrown instanceof SlopError)) throw thrown; scope.set('理由', thrown.message); yield* block(node.other, scope, depth); } break;
        case 'define': procedures.set(node.name, node); break;
        case 'do': yield* value(node.call, scope, depth); break;
        case 'break': throw new Break(line);
        case 'return': throw new Return(yield* value(node.value, scope, depth), line);
      }
    }
  }

  try {
    yield* block(program, globals, 0);
    // 「あとでやる」は、全部終わってから、頼まれた順にやる。やっている間に増えた分もやる
    for (const { body, scope } of later) yield* block(body, scope, 0);
  } catch (thrown) {
    if (thrown instanceof Break) throw new SlopError('くり返していないので、やめられません', thrown.line);
    if (thrown instanceof Return) throw new SlopError('手順の外では、返せません', thrown.line);
    throw thrown;
  }
  return result;
}

/** 終わったあとの報告。言い訳が多いほど長い */
export const report = ({ steps, sorry, someday, skipped }: Result): string => [
  `${steps} 手で終わりました。`, skipped && `「たぶん」を ${skipped} 回見送りました。`, sorry && `${sorry} 回謝りました。`, someday && `「そのうち」が ${someday} 件残っています。`,
].filter(Boolean).join('');

interface Problem { expected?: { type: string; text?: string; description?: string }[] | null; location?: { start: { offset: number; line: number } } }

/** 文法に合わないところを、人に伝わる言葉にする */
export function explain(error: unknown, source: string): SlopError & { at: number } {
  const { expected, location } = error as Problem;
  const at = location?.start.offset ?? 0;
  const before = source.slice(0, at).trimEnd();
  const expects = (text: string) => Boolean(expected?.some((one) => one.text === text || one.description === text));
  const rest = source.slice(at).split('\n')[0]!.slice(0, 12);
  const message = expects('。') && !/[。{}]$/.test(before) ? '文の終わりの「。」を忘れています'
    : expects('」') ? '「」が閉じていません'
      : at >= source.trimEnd().length && expects('}') ? '{ が閉じていません'
        : /[一-龠々ァ-ヴー]$/.test(source.slice(0, at)) && /^[ぁ-ん]/.test(rest) ? `「${rest}」のところが読めません。名前に、ひらがなは使えません`
        : rest ? `「${rest}」のところが読めません` : '続きがありません';
  // 「。」を忘れた行は、気づいた行より前にある
  const line = source.slice(0, expects('。') ? before.length : Math.min(at, source.trimEnd().length)).split('\n').length;
  return Object.assign(new SlopError(message, line), { at: expects('。') ? Math.max(0, before.length - 1) : at });
}
