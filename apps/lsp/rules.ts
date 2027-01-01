// エディターに出す波線と、直し方を決める。
import { examine } from '../library/slop.ts';
import { KINDS } from '../web/check/judge.ts';

export interface Finding { from: number; to: number; kind: string; word: string; message: string; fix: Fix | null }
export interface Fix { title: string; from: number; to: number; text: string }

const REASONS = ['言い切れるなら、言い切ってください', '消しても意味が変わらないかもしれません', '謝る前に、直してください', 'いつやるか書くか、やらないと書いてください', '数字か、試した結果を書いてください'];

/** そのまま消しても文が壊れない言葉だけ。「かもしれません」のような文末は、人が直すしかない。 */
const REMOVABLE = /^(たぶん|おそらく|念のため|基本的に|まとめると|間違いなく)$/;
const ENDINGS: Record<string, string> = { 'と言えるでしょう': 'です', 'と思われます': 'です', 'と考えられます': 'です' };

export async function inspect(text: string): Promise<{ findings: Finding[]; score: number; verdict: string }> {
  const { hits, score, verdict } = await examine(text);
  const code = codeRanges(text);
  const findings = hits.filter(({ from }) => !code.some(([start, end]) => from >= start && from < end)).map(({ from, length, kind }) => {
    const to = from + length;
    const word = text.slice(from, to);
    let fix: Fix | null = null;
    if (REMOVABLE.test(word)) {
      const end = /[、,]/.test(text[to] ?? '') ? to + 1 : to;
      fix = { title: `「${word}」を消す`, from, to: end, text: '' };
    } else if (ENDINGS[word]) fix = { title: `「${ENDINGS[word]}」と言い切る`, from, to, text: ENDINGS[word] };
    return { from, to, kind: KINDS[kind]!, word, message: `${KINDS[kind]}: 「${word}」。${REASONS[kind]}。`, fix };
  });
  return { findings, score, verdict };
}

/** コードの中は、スロップでも指摘しない。 */
function codeRanges(text: string): [number, number][] {
  return [...text.matchAll(/^(```|~~~)[^]*?^\1|`[^`\n]+`/gm)].map(({ index, 0: found }) => [index, index + found.length]);
}
