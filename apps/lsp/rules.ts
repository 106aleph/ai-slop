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

/** コードの中は、スロップでも指摘しない。 */
function codeRanges(text: string): [number, number][] {
  return [...text.matchAll(/^(```|~~~)[^]*?^\1|`[^`\n]+`/gm)].map(({ index, 0: found }) => [index, index + found.length]);
}
