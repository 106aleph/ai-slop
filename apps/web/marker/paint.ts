// 開いているページの中で動くところ。文字を読み、マーカーを引き、消せるものを消す。
// マーカーは CSS の Custom Highlight API で引くので、ページの部品は 1 つも増えない。
import { fixFor } from '../check/fix.ts';
import type { Hit } from '../check/judge.ts';

export const COLORS = ['#ffe45c', '#ffb0cf', '#a9cfff', '#b9efa8', '#ffc182'] as const;
const LONG = 300_000;
const SKIP = 'script, style, noscript, template, textarea, input, select, code, pre, kbd, svg, canvas, [contenteditable], [aria-hidden=true]';

interface Piece { node: Text; from: number }
let pieces: Piece[] = [];
let text = '';
const before = new Map<Text, string>();

const blockOf = (node: Node): Element | null => {
  let element = node.parentElement;
  while (element && /^(inline|contents|ruby)/.test(getComputedStyle(element).display)) element = element.parentElement;
  return element;
};

/** 見えている文字だけをつなぐ。段落が変わるところには、改行を入れる */
export function read(root: Element = document.body): string {
  pieces = [];
  text = '';
  let last: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (node) => node.parentElement?.closest(SKIP) || !node.parentElement?.checkVisibility() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  for (let node = walker.nextNode() as Text | null; node && text.length < LONG; node = walker.nextNode() as Text | null) {
    if (!node.data.trim()) continue;
    const block = blockOf(node);
    if (last && block !== last) text += '\n';
    last = block;
    pieces.push({ node, from: text.length });
    // 長さを変えずに、行の途中の改行だけ空白にする
    text += node.data.replace(/\s/g, ' ');
  }
  return text;
}

/** 文字の位置を、ページの中の場所に戻す */
function place(at: number, end: boolean): [Text, number] | null {
  let low = 0;
  let high = pieces.length - 1;
  const point = end ? at - 1 : at;
  while (low < high) { const middle = Math.ceil((low + high) / 2); if (pieces[middle]!.from <= point) low = middle; else high = middle - 1; }
  const piece = pieces[low];
  return piece && piece.node.isConnected && at - piece.from <= piece.node.data.length ? [piece.node, at - piece.from] : null;
}

const style = (kind: number) => `::highlight(slop-${kind}) { background-color: ${COLORS[kind]}; color: #111; }`;
export const canMark = () => 'highlights' in CSS;

export function mark(hits: Hit[]): number {
  clear();
  if (!canMark()) return 0;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync([...COLORS.map((_, kind) => style(kind)), '::highlight(slop-now) { background-color: #111; color: #fff; }'].join('\n'));
  document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((old) => old !== paint), sheet];
  paint = sheet;
  let count = 0;
  for (const kind of COLORS.keys()) {
    const ranges: Range[] = [];
    for (const { from, length } of hits.filter((hit) => hit.kind === kind)) {
      const [start, end] = [place(from, false), place(from + length, true)];
      if (!start || !end) continue;
      const range = new Range();
      range.setStart(...start);
      range.setEnd(...end);
      ranges.push(range);
    }
    count += ranges.length;
    marked.push(...ranges);
    if (ranges.length) CSS.highlights.set(`slop-${kind}`, new Highlight(...ranges));
  }
  marked.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
  return count;
}
let paint: CSSStyleSheet | null = null;
/** 引いたところ。ページの上から順 */
let marked: Range[] = [];
let standing = -1;

/** 引いたところへ、順に飛ぶ。way が 1 なら次、-1 なら前 */
export function jump(way: 1 | -1): { at: number; count: number } {
  let [行き先, 手]: [number, any] = [1, null];
  for (;;) switch (行き先) {
    case 1: 手 = marked.filter((range) => range.startContainer.isConnected && !range.collapsed); 行き先 = 手.length ? 2 : 6; break;
    case 2: standing = standing < 0 ? (way < 0 ? 手.length - 1 : 0) : (standing + way + 手.length) % 手.length; way = 手.length; 行き先 = 3; break;
    // way は、もう向きではなく、数
    case 3: 手 = new Highlight(手[standing]); 手.priority = 1; CSS.highlights.set('slop-now', 手); 行き先 = 4; break;
    case 4: 手 = [...手][0].startContainer.parentElement; 手?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); 行き先 = 5; break;
    case 5: return { at: standing + 1, count: way };
    case 6: return { at: 0, count: 0 };
  }
}

export function clear() {
  marked = [];
  standing = -1;
  if (canMark()) CSS.highlights.delete('slop-now');
  if (canMark()) for (const kind of COLORS.keys()) CSS.highlights.delete(`slop-${kind}`);
}

/** 消しても文が壊れない言葉だけを消す。後ろから消すので、位置がずれない */
export function erase(hits: Hit[]): number {
  clear();
  let count = 0;
  for (const { from, length } of [...hits].sort((a, b) => b.from - a.from)) {
    const fix = fixFor(text, from, from + length);
    const start = fix && place(fix.from, false);
    const end = fix && place(fix.to, true);
    // 途中でリンクなどをまたぐ言葉は、触らない
    if (!fix || !start || !end || start[0] !== end[0]) continue;
    const [node, at] = start;
    if (!before.has(node)) before.set(node, node.data);
    node.replaceData(at, end[1] - at, fix.text);
    count++;
  }
  return count;
}

export function restore(): number {
  for (const [node, data] of before) node.data = data;
  const count = before.size;
  before.clear();
  return count;
}
