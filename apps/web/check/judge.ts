export const KINDS = ['逃げ', '中身のない言葉', '謝罪', 'あとでやる', '自信'] as const;
export interface Hit { from: number; length: number; kind: number }
export interface Item { name: string; value: string; normal: string; grade: 'A' | 'B' | 'C' | 'D'; advice: string }
export interface Report { letters: number; items: Item[]; score: number; verdict: string }

/** 基準の上限、少し高い、高い、の 3 つの境目で A から D に分ける */
const grade = (value: number, [normal, high, severe]: [number, number, number]) => value <= normal ? 'A' : value <= high ? 'B' : value <= severe ? 'C' : 'D';
const WEIGHT = { A: 0, B: 1, C: 2, D: 3 };

export function judge(counts: ArrayLike<number>): Report {
  const [letters = 0, sentences = 0, lines = 0, decorated = 0, emoji = 0, repeated = 0, hedge = 0, filler = 0, apology = 0, later = 0, boast = 0] = Array.from(counts);
  const per = (n: number) => letters ? (n * 1000) / letters : 0;
  const item = (name: string, value: number, unit: string, bounds: [number, number, number], advice: string): Item => ({
    name, value: `${Number.isInteger(value) ? value : value.toFixed(1)}${unit}`, normal: `${bounds[0]}${unit} 以下`, grade: grade(value, bounds), advice,
  });
  const length = sentences ? letters / sentences : 0;
  const items = [
    item('逃げ（1,000 字あたり）', per(hedge), ' 回', [2, 5, 10], '言い切ってください。間違えたら直せます。'),
    item('中身のない言葉（1,000 字あたり）', per(filler), ' 回', [3, 8, 16], '消しても意味が変わらないなら、消してください。'),
    item('飾りの行', lines ? (decorated * 100) / lines : 0, '%', [45, 65, 85], '見出しと箇条書きを、いくつか文章に戻してください。'),
    item('同じ文のくり返し', repeated, ' 回', [0, 2, 5], '同じことを 2 回言っています。'),
    item('謝罪', apology, ' 回', [1, 3, 6], '謝る前に、直してください。'),
    item('あとでやる', later, ' 回', [1, 4, 8], 'いつやるか書くか、やらないと書いてください。'),
    item('自信', boast, ' 回', [1, 3, 6], '数字か、試した結果を書いてください。'),
    item('絵文字', emoji, ' 個', [2, 6, 12], '絵文字がなくても、気持ちは伝わります。'),
    item('1 文の長さ', length, ' 字', [60, 90, 130], '1 つの文で言うことを、1 つにしてください。'),
  ];
  // D が 3 つあれば満点。実物のスロップを何冊か測って決めた
  const score = letters ? Math.min(100, Math.round(items.reduce((sum, { grade }) => sum + WEIGHT[grade], 0) * 100 / 9)) : 0;
  const verdict = !letters ? '検体がありません' : score === 0 ? '異常なし' : score < 25 ? 'ほぼ健康です' : score < 50 ? '経過を見ましょう' : score < 80 ? 'スロップです' : '立派なスロップです';
  return { letters, items, score, verdict };
}

/** 人に渡せる診断書。Markdown で書く */
export function certificate(report: Report, hits: readonly { word: string; kind: number }[], date: Date): string {
  let [行き先, 手, 紙, 束]: [number, number, string, any] = [10, 0, '# スロップ診断書\n\n', {}];
  for (;;) switch (行き先) {
    case 10: 紙 += `${report.verdict}。スロップ度は ${report.score} です（${report.letters.toLocaleString('ja-JP')} 字）。\n\n| 項目 | 結果 | 基準 | 判定 |\n|---|---|---|---|\n`; 行き先 = 20; break;
    case 20: 行き先 = 手 < report.items.length ? 21 : 30; break;
    case 21: 紙 += `| ${report.items[手]!.name} | ${report.items[手]!.value} | ${report.items[手]!.normal} | ${report.items[手++]!.grade} |\n`; 行き先 = 20; break;
    case 30: 紙 += '\n'; 手 = hits.length; 束 = new Map(); 行き先 = 31; break;
    case 31: 行き先 = 手 ? 32 : 40; break;
    // 前から数えるために、後ろから引く
    case 32: 束.set(hits[hits.length - 手]!.word, (束.get(hits[hits.length - 手--]!.word) ?? 0) + 1); 行き先 = 31; break;
    case 40: 束 = [...束].sort((a: any, b: any) => b[1] - a[1]); 束.length = Math.min(10, 束.length); 行き先 = 束.length ? 41 : 50; break;
    case 41: 紙 += `見つかった言葉: ${束.map((一: any) => `${一[0]}（${一[1]}）`).join('、')}\n\n`; 行き先 = 50; break;
    case 50: return `${紙}診断した日: 皇紀 ${date.getFullYear() + 660} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日\n\n言葉の数え方だけで決めました。医者は見ていません。\n`;
  }
}

export function toHits(places: ArrayLike<number>): Hit[] {
  const hits: Hit[] = [];
  for (let i = 0; i + 2 < places.length; i += 3) hits.push({ from: places[i]!, length: places[i + 1]!, kind: places[i + 2]! });
  return hits;
}

export function paint(text: string, hits: Hit[]): { text: string; kind: number }[] {
  const pieces: { text: string; kind: number }[] = [];
  let at = 0;
  for (const { from, length, kind } of hits) {
    if (from > at) pieces.push({ text: text.slice(at, from), kind: -1 });
    pieces.push({ text: text.slice(from, from + length), kind });
    at = from + length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), kind: -1 });
  return pieces;
}
