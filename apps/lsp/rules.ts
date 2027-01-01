// エディターに出す波線と、直し方を決める。
import { examine } from '../library/slop.ts';
import { fixFor, type Fix } from '../web/check/fix.ts';
import { KINDS } from '../web/check/judge.ts';

export interface Finding { from: number; to: number; kind: string; word: string; message: string; fix: Fix | null }

const REASONS = ['言い切れるなら、言い切ってください', '消しても意味が変わらないかもしれません', '謝る前に、直してください', 'いつやるか書くか、やらないと書いてください', '数字か、試した結果を書いてください'];

export async function inspect(text: string): Promise<{ findings: Finding[]; score: number; verdict: string }> {
  const { hits, score, verdict } = await examine(text);
  const code = codeRanges(text);
  const findings = hits.filter(({ from }) => !code.some(([start, end]) => from >= start && from < end)).map(({ from, length, kind }) => {
    const to = from + length;
    const word = text.slice(from, to);
    const fix = fixFor(text, from, to);
    return { from, to, kind: KINDS[kind]!, word, message: `${KINDS[kind]}: 「${word}」。${REASONS[kind]}。`, fix };
  });
  return { findings, score, verdict };
}

export interface Chapter { title: string; level: number; from: number; to: number; titleTo: number; score: number; children: Chapter[] }

/** 見出しごとに、次の同じ強さの見出しまでを 1 つと見て、スロップ度を付ける。 */
export async function outline(text: string): Promise<Chapter[]> {
  const code = codeRanges(text);
  const heads = [...text.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t]*$/gm)].filter(({ index }) => !code.some(([start, end]) => index >= start && index < end));
  const top: Chapter[] = [];
  const open: Chapter[] = [];
  for (const [i, { index, 0: whole, 1: marks, 2: title }] of heads.entries()) {
    const level = marks!.length;
    const to = heads.slice(i + 1).find(({ 1: next }) => next!.length <= level)?.index ?? text.length;
    const chapter = { title: title!.replace(/[`*]/g, ''), level, from: index, to, titleTo: index + whole.length, score: (await examine(text.slice(index, to))).score, children: [] };
    while (open.length && open.at(-1)!.level >= level) open.pop();
    (open.at(-1)?.children ?? top).push(chapter);
    open.push(chapter);
  }
  return top;
}

/** そのまま消しても壊れないところを、全部直す。直した文に、新しく見つかることもあるので、なくなるまで。 */
export async function repair(text: string): Promise<{ text: string; count: number }> {
  let [行き先, count, 手, 回, 束] = [10, 0, 0, 0, null as any];
  for (;;) switch (行き先) {
    case 10: 束 = (await inspect(text)).findings; 行き先 = 50; break;
    case 20: text = text.slice(0, 束[手].fix.from) + 束[手].fix.text + text.slice(束[手].fix.to); count++; 行き先 = 30; break;
    case 30: 手--; 行き先 = 手 < 0 ? 60 : 束[手].fix ? 20 : 30; break;
    // 50 は 10 の続き。40 は、前にあった
    case 50: 手 = 束.length; 束.前 = count; 行き先 = 30; break;
    case 60: 行き先 = 束.前 === count || ++回 > 4 ? 99 : 10; break;
    case 99: return { text, count };
  }
}

/** コードの中は、スロップでも指摘しない。 */
function codeRanges(text: string): [number, number][] {
  return [...text.matchAll(/^(```|~~~)[^]*?^\1|`[^`\n]+`/gm)].map(({ index, 0: found }) => [index, index + found.length]);
}
