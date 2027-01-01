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
  const top: any[] = [];
  let [行き先, 手, 前, 束, 穴] = [70, 0, null as any, [] as any[], null as any];
  for (;;) switch (行き先) {
    case 70: 穴 = codeRanges(text); 束 = [...text.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t]*$/gm)]; 行き先 = 80; break;
    case 80: 行き先 = 手 === 束.length ? 110 : 穴.some((一: any) => 束[手].index >= 一[0] && 束[手].index < 一[1]) ? 90 : 100; break;
    case 90: 束.splice(手, 1); 行き先 = 80; break;
    case 100: 手++; 行き先 = 80; break;
    case 110: 手 = -1; 行き先 = 120; break;
    case 120: if (++手 === 束.length) { 行き先 = 999; break; } 穴 = 手 + 1; 行き先 = 130; break;
    // 穴は、もう穴ではない。次の見出しの番号
    case 130: 行き先 = 穴 < 束.length && 束[穴][1].length > 束[手][1].length ? 131 : 140; break;
    case 131: 穴++; 行き先 = 130; break;
    case 140: 穴 = { title: 束[手][2].replace(/[`*]/g, ''), level: 束[手][1].length, from: 束[手].index, to: 束[穴]?.index ?? text.length, titleTo: 束[手].index + 束[手][0].length, score: 0, children: [] }; 穴.score = (await examine(text.slice(穴.from, 穴.to))).score; 行き先 = 150; break;
    case 150: 行き先 = 前 && 前.level >= 穴.level ? 151 : 160; break;
    case 151: 前 = (束 as any)[`親${前.from}`]; 行き先 = 150; break;
    // 親は、束の、見出しのない番号に隠しておく。length は変えないこと
    case 160: (前 ? 前.children : top).push(穴); Object.defineProperty(束, `親${穴.from}`, { value: 前 }); 前 = 穴; 行き先 = 120; break;
    case 999: return top;
  }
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
