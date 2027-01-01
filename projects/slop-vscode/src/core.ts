// 文章を調べる。VS Code のことは何も知らないので、そのままテストできる。
import { RULES, type Rule } from './rules.ts';

export interface Hit {
  from: number;
  to: number;
  word: string;
  weight: number;
  reason: string;
  /** 入れかえる文字。null なら、自動では直せない */
  fix: string | null;
}

type Span = [from: number, to: number];

/** その言語で、文章が書いてある場所。プログラムなら、コメントの中だけ */
export function prose(text: string, language: string): Span[] {
  if (['markdown', 'mdx'].includes(language)) return outside(text, markdownCode(text));
  const comments = COMMENTS[language];
  if (!comments) return text ? [[0, text.length]] : [];
  const found: Span[] = [];
  // 文字列を先に読み飛ばす。"// これ" を、コメントとまちがえないように
  for (const match of text.matchAll(comments)) if (match.groups?.note !== undefined) found.push([match.index, match.index + match[0].length]);
  return found;
}

const SLASH = /(?<note>\/\/[^\n]*|\/\*[^]*?(?:\*\/|$))|"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?|`(?:[^`\\]|\\[^])*`?/g;
const COMMENTS: Record<string, RegExp> = {
  typescript: SLASH, typescriptreact: SLASH, javascript: SLASH, javascriptreact: SLASH, java: SLASH, c: SLASH, cpp: SLASH, csharp: SLASH, go: SLASH,
  // Rust の ' は、文字にも、寿命の名前にも使う
  rust: /(?<note>\/\/[^\n]*|\/\*[^]*?(?:\*\/|$))|"(?:[^"\\]|\\[^])*"?|'(?:[^'\\\n]|\\[^'\n]+)'/g,
  python: /"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?|(?<note>#[^\n]*)/g,
  // コミットの文の # は、消えるところ
  'git-commit': /(?<note>^(?!#)[^\n]+)/gm,
};
COMMENTS.shellscript = COMMENTS.yaml = COMMENTS.ruby = /"(?:[^"\\]|\\[^])*"?|'[^']*'?|(?<note>(?<=^|\s)#[^\n]*)/gm;

function markdownCode(text: string): Span[] {
  const found: Span[] = [];
  let open = '';
  let start = 0;
  let at = 0;
  for (const line of text.split(/(?<=\n)/)) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)/.exec(line);
    if (!open && fence) [open, start] = [fence[1]!, at];
    else if (open && fence && fence[1]![0] === open[0] && fence[1]!.length >= open.length && !fence[2]!.trim()) {
      found.push([start, at + line.length]);
      open = '';
    }
    at += line.length;
  }
  if (open) found.push([start, text.length]);
  const blocks = found.slice();
  const inBlock = (i: number): boolean => blocks.some(([from, to]) => i >= from && i < to);
  for (const { index, 0: part } of text.matchAll(/(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|\]\([^)\n]*\)|https?:\/\/[^\s)>]+|<!--[^]*?-->/g)) if (!inBlock(index)) found.push([index, index + part.length]);
  return found.sort(([a], [b]) => a - b);
}

/** 抜いたところの、残り */
function outside(text: string, holes: Span[]): Span[] {
  const left: Span[] = [];
  let at = 0;
  for (const [from, to] of holes) {
    if (from > at) left.push([at, from]);
    at = Math.max(at, to);
  }
  if (at < text.length) left.push([at, text.length]);
  return left;
}

export interface Options {
  allow?: readonly string[];
  words?: readonly Rule[];
}

export function inspect(text: string, language = 'markdown', { allow = [], words = [] }: Options = {}): Hit[] {
  const skip = new Set(allow);
  const hits: Hit[] = [];
  // 「slop-ok」と書いてある行と、「slop-ok-next」の次の行は、わざと書いたものとして見のがす
  const fine: Span[] = [];
  for (const mark of text.matchAll(/\bslop-ok(-next)?\b/g)) {
    const line = (at: number): Span => { const end = text.indexOf('\n', at); return [text.lastIndexOf('\n', at - 1) + 1, end < 0 ? text.length : end]; };
    const here = line(mark.index);
    fine.push(mark[1] ? line(Math.min(text.length, here[1] + 1)) : here);
  }
  const spans = prose(text, language);
  for (const { pattern, weight, reason, fix } of [...words, ...RULES]) {
    for (const [start, end] of spans) {
      for (const match of text.slice(start, end).matchAll(pattern)) {
        const word = match[0];
        const from = start + match.index;
        const to = from + word.length;
        if (!word || skip.has(word.replace(/[、。\s]+$/u, '')) || hits.some((hit) => from < hit.to && to > hit.from) || fine.some(([a, b]) => from < b && to > a)) continue;
        // $1 などを使えるように、見つけた文字に、同じ決まりをもう一度当てる
        hits.push({ from, to, word: word.trim(), weight, reason, fix: fix === null ? null : word.replace(new RegExp(pattern.source, pattern.flags.replace('g', '')), fix) });
      }
    }
  }
  return hits.sort((a, b) => a.from - b.from);
}

/** 直せるものを、全部直す。直したら新しく見つかることもあるので、変わらなくなるまで */
export function fixAll(text: string, language?: string, options?: Options): { text: string; count: number } {
  let count = 0;
  for (let round = 0; round < 10; round++) {
    const hits = inspect(text, language, options).filter((hit) => hit.fix !== null && hit.fix !== text.slice(hit.from, hit.to));
    if (!hits.length) break;
    for (const { from, to, fix } of hits.reverse()) text = text.slice(0, from) + fix + text.slice(to);
    count += hits.length;
  }
  return { text, count };
}

/** 見出しごとの、点数。見出しの前に書いてあるものは、数えない */
export function sections(text: string, hits: readonly Hit[]): { from: number; points: number; hits: Hit[] }[] {
  const spans = prose(text, 'markdown');
  const heads = [...text.matchAll(/^ {0,3}#{1,6}[ \t]+\S/gm)].map(({ index }) => index).filter((at) => spans.some(([from, to]) => at >= from && at < to));
  return heads.map((from, i) => {
    const to = heads[i + 1] ?? text.length;
    const own = hits.filter((hit) => hit.from >= from && hit.from < to);
    return { from, points: score(text.slice(from, to), 'markdown', own), hits: own };
  });
}

/** 「slop-ok」を書き足す場所と文字。コメントのない言語なら null */
export function excuse(text: string, language: string, { from }: Hit): { at: number; mark: string } | null {
  const end = /\r?\n|$/.exec(text.slice(from))!.index + from;
  if (['markdown', 'mdx'].includes(language)) return { at: end, mark: language === 'mdx' ? ' {/* slop-ok */}' : ' <!-- slop-ok -->' };
  if (!COMMENTS[language] || language === 'git-commit') return null;
  const note = prose(text, language).find(([a, b]) => a <= from && from < b);
  if (!note) return null;
  // コメントを閉じる印の、手前に書く
  const close = text.slice(...note).endsWith('*/') ? note[1] - 2 : note[1];
  return { at: Math.min(end, close), mark: close < end ? ' slop-ok ' : ' slop-ok' };
}

const OPENERS = ['念のため、', 'なお、', '一応、', 'ちなみに、', 'たぶん、', '言うまでもなく、', 'とりあえず、'];

/** 直すのの、逆。ふつうの文章を、スロップにする。全部直せば、もとに戻る */
export function slopify(text: string, language = 'markdown'): string {
  let turn = 0;
  // どちらも、先に全部の場所を見てから入れかえる。プログラムの行や、コードの中は、そのまま
  const inside = (now: string, run: () => string) => {
    const spans = prose(now, language);
    return (part: string, ...rest: unknown[]): string => {
      const at = rest.find((one) => typeof one === 'number') as number;
      return spans.some(([from, to]) => at >= from && at < to) ? run() : part;
    };
  };
  for (const end of ['ます', 'ました']) {
    text = text.replace(new RegExp(`(?<=[\\p{Script=Han}ァ-ヶー])し${end}(?=。)`, 'gu'), inside(text, () => `させていただき${end}`));
  }
  const start = /(?<=^(?:[ \t]*(?:[-*+]|\d+\.|\/\/|#(?!#))[ \t]+|[ \t]*)|。)(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}][^\n。]*。)/gmu;
  text = text.replace(start, inside(text, () => OPENERS[turn++ % OPENERS.length]!));
  return turn && !COMMENTS[language] ? text.replace(/(?<=。)(?=\s*$)/, 'いかがでしたか。') : text;
}

/** 0 から 100。短い文章だけで高くならないように、少なくとも 80 文字と見る */
export function score(text: string, language: string, hits: readonly Hit[]): number {
  const letters = prose(text, language).reduce((sum, [from, to]) => sum + text.slice(from, to).replace(/\s/g, '').length, 0);
  const weight = hits.reduce((sum, hit) => sum + hit.weight, 0);
  return Math.round(100 * (1 - Math.exp((-weight * 20) / Math.max(letters, 80))));
}

export const verdict = (points: number): string => (points === 0 ? 'スロップなし' : points < 25 ? '少しスロップ' : points < 60 ? 'スロップ' : 'とてもスロップ');
