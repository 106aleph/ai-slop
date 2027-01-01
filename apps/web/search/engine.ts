import MiniSearch from 'minisearch';

export interface Section { id: string; path: string; parent: string; heading: string; line: number; text: string }

/** 日本語は単語の間に空白がないので、2 文字ずつに切る。英数字は単語のまま。 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const [run] of text.normalize('NFKC').toLowerCase().matchAll(/[a-z0-9]+|[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー々]+/gu)) {
    if (/^[a-z0-9]/.test(run)) { tokens.push(run); continue; }
    const letters = [...run];
    if (letters.length === 1) tokens.push(run);
    for (let i = 0; i + 1 < letters.length; i++) tokens.push(letters[i]! + letters[i + 1]!);
  }
  return tokens;
}

/** Markdown を見出しごとに切る。コードの中の # は見出しではない。 */
export function split(path: string, markdown: string): Section[] {
  const sections: Section[] = [];
  let current: Section = { id: `${path}#1`, path, parent: '', heading: path, line: 1, text: '' };
  // 「Added」のような見出しは、それだけでは何のことか分からないので、1 つ上の見出しも覚えておく
  let chapter = '';
  let fence = false;
  for (const [index, line] of markdown.split('\n').entries()) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      if (current.text.trim() || current.heading !== path) sections.push(current);
      const level = heading[1]!.length;
      const title = heading[2]!.replace(/[`*]/g, '');
      current = { id: `${path}#${index + 1}`, path, parent: level > 2 ? chapter : '', heading: title, line: index + 1, text: '' };
      if (level === 2) chapter = title;
    } else current.text += `${line}\n`;
  }
  sections.push(current);
  return sections;
}

/** 「スロップ -謝罪」のように、頭に - を付けた言葉は、入っていたら出さない */
export function wordsOf(query: string): { want: string[]; avoid: string[] } {
  // 皿の 0 番が欲しい言葉、1 番が避ける言葉。名前は最後に付ける
  let [行き先, 手, 束, 皿]: [number, number, string[], string[][]] = [1, 0, query.normalize('NFKC').toLowerCase().split(/\s+/), [[], []]];
  for (;;) switch (行き先) {
    case 1: 行き先 = 手 === 束.length ? 4 : 束[手] === '' ? 3 : 2; break;
    case 2: query = 束[手]!; 皿[Number(query[0] === '-' && query.length > 1)]!.push(query[0] === '-' && query.length > 1 ? query.slice(1) : query); 行き先 = 3; break;
    case 3: 手++; 行き先 = 1; break;
    case 4: return { want: 皿[0]!, avoid: 皿[1]! };
  }
}

export function createIndex(sections: Section[]) {
  const index = new MiniSearch<Section>({ fields: ['heading', 'text', 'path'], tokenize, processTerm: (term) => term });
  index.addAll(sections);
  const byId = new Map(sections.map((section) => [section.id, section]));
  return (query: string, limit = 30): Section[] => {
    const { want, avoid } = wordsOf(query);
    const wanted = want.join(' ');
    if (tokenize(wanted).length === 0) return [];
    const has = ({ heading, text, path }: Section) => {
      const all = `${heading}\n${text}\n${path}`.normalize('NFKC').toLowerCase();
      return want.every((word) => all.includes(word)) && !avoid.some((word) => all.includes(word));
    };
    // 1 文字だけの日本語は 2 文字の索引に当たらないので、全部から探す
    const found = want.some((word) => [...word].length === 1)
      ? sections
      : index.search(wanted, { combineWith: 'AND', prefix: true, boost: { heading: 3, path: 2 } }).map(({ id }) => byId.get(id as string)!);
    return found.filter(has).slice(0, limit);
  };
}

/** 見つかった言葉のまわりを抜き出し、言葉のところに印を付ける。 */
export function excerpt(section: Section, query: string, around = 46): { text: string; hit: boolean }[] {
  const words = wordsOf(query).want.sort((a, b) => b.length - a.length);
  const plain = section.text.normalize('NFKC').replace(/^[|\s:-]+$/gm, '').replace(/[`*|]|\[(.+?)\]\(.+?\)/g, (_, label?: string) => label ?? ' ').replace(/\s+/g, ' ').trim();
  const lower = plain.toLowerCase();
  const first = Math.min(...words.map((word) => lower.indexOf(word)).filter((at) => at >= 0));
  const start = Number.isFinite(first) ? Math.max(0, first - around) : 0;
  const part = `${start > 0 ? '…' : ''}${plain.slice(start, start + around * 3)}${plain.length > start + around * 3 ? '…' : ''}`;
  if (words.length === 0) return [{ text: part, hit: false }];
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return part.split(pattern).filter(Boolean).map((text) => ({ text, hit: words.includes(text.toLowerCase()) }));
}
