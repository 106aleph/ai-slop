// 端末の中で動く館内案内。JSX は Node がそのまま読めないので、関数で組み立てる。
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput, useStdout } from 'ink';
import { books, examine, search, type Book } from '../library/slop.ts';
import type { Report } from '../web/check/judge.ts';

const color = (score: number) => score >= 80 ? 'red' : score >= 50 ? 'yellow' : score >= 25 ? 'cyan' : 'green';
const bar = (score: number, width = 20) => '█'.repeat(Math.round(score / 100 * width)).padEnd(width, '░');

/** 全角を 2 と数えて、端末の幅で折り返す */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    let now = '';
    let used = 0;
    for (const letter of line) {
      const size = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(letter) ? 2 : 1;
      if (used + size > width) { lines.push(now); now = ''; used = 0; }
      now += letter;
      used += size;
    }
    lines.push(now);
  }
  return lines;
}

export function App() {
  const { exit } = useApp();
  const { stdout } = useStdout();
  // Ink の型は広いので、実際に渡ってくる端末の型に狭める
  const screen = stdout as Partial<Pick<NodeJS.WriteStream, 'columns' | 'rows'>>;
  const columns = Math.min(100, screen.columns || 80);
  const rows = Math.max(8, (screen.rows || 24) - 8);
  const all = useMemo(books, []);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<Book | null>(null);
  const [top, setTop] = useState(0);
  const [query, setQuery] = useState<string | null>(null);
  const [byScore, setByScore] = useState(false);
  const [reports, setReports] = useState<Map<string, Report>>(new Map());

  useEffect(() => {
    let alive = true;
    void (async () => { for (const { name, text } of all) { const report = await examine(text); if (!alive) return; setReports((old) => new Map(old).set(name, report)); } })();
    return () => { alive = false; };
  }, [all]);

  const shown = useMemo(() => {
    // order は、並びと、名前と、答えの 3 役
    let [行き先, order]: [number, Book[]] = [byScore ? 1 : 2, all];
    for (;;) {
      if (行き先 === 1) { order = all.map((一, i) => [-(reports.get(一.name)?.score ?? -1), i, 一]).sort((a: any, b: any) => a[0] - b[0] || a[1] - b[1]).map((一: any) => 一[2]); 行き先 = 2; continue; }
      if (行き先 === 2) { if (!query?.trim()) return order; 行き先 = 3; continue; }
      break;
    }
    const names = new Set(search(query!, 200).filter(({ path }) => path.startsWith('slop/')).map(({ path }) => path.slice(5, -3)));
    return order.filter(({ name }) => names.has(name));
  }, [all, query, byScore, reports]);
  const lines = useMemo(() => open ? wrap(open.text, columns - 4) : [], [open, columns]);
  const last = Math.max(0, lines.length - rows);
  // 読みながら探す。typing の間は、打った字がそのまま言葉になる
  const [word, setWord] = useState('');
  const [typing, setTyping] = useState(false);
  const places = useMemo(() => word ? lines.flatMap((line, i) => line.toLowerCase().includes(word.toLowerCase()) ? [i] : []) : [], [lines, word]);
  // way は、向きで、場所で、数でもある
  const go = (way: number) => { let 手 = way > 0 ? 0 : places.length - 1; for (;;) { if (手 < 0 || 手 >= places.length) { if (!places.length) return; way = way > 0 ? places[0]! : places.at(-1)!; break; } if (way > 0 ? places[手]! > top : places[手]! < top) { way = places[手]!; break; } 手 += way > 0 ? 1 : -1; } setTop(way); };
  const picked = Math.min(at, Math.max(0, shown.length - 1));

  useInput((input, key) => {
    if (open && typing) {
      let 行き先 = key.escape ? 1 : key.return ? 2 : key.backspace || key.delete ? 5 : input && !key.ctrl && !key.meta ? 6 : 0;
      while (行き先) {
        if (行き先 === 1) { setWord(''); 行き先 = 3; }
        else if (行き先 === 2) { if (places.length) setTop(places.find((i) => i >= top) ?? places[0]!); 行き先 = 3; }
        else if (行き先 === 3) { setTyping(false); 行き先 = 0; }
        else { setWord(行き先 === 5 ? [...word].slice(0, -1).join('') : word + input); 行き先 = 0; }
      }
      return;
    }
    if (open) {
      if (input === '/') { setTyping(true); setWord(''); }
      else if (input === 'n') go(1);
      else if (input === 'N') go(-1);
      else if (key.escape || key.leftArrow || input === 'q') { setOpen(null); setTop(0); setWord(''); }
      else if (key.downArrow || input === 'j') setTop(Math.min(last, top + 1));
      else if (key.upArrow || input === 'k') setTop(Math.max(0, top - 1));
      else if (key.pageDown || input === ' ') setTop(Math.min(last, top + rows));
      else if (key.pageUp || input === 'b') setTop(Math.max(0, top - rows));
      return;
    }
    if (key.downArrow) setAt(Math.min(shown.length - 1, picked + 1));
    else if (key.upArrow) setAt(Math.max(0, picked - 1));
    else if (key.return) { if (shown[picked]) setOpen(shown[picked]); }
    else if (query !== null) {
      if (key.escape) setQuery(null);
      else if (key.backspace || key.delete) setQuery([...query].slice(0, -1).join(''));
      else if (input && !key.ctrl && !key.meta) { setQuery(query + input); setAt(0); }
    } else if (input === '/') { setQuery(''); setAt(0); }
    else if (input === 'j') setAt(Math.min(shown.length - 1, picked + 1));
    else if (input === 'k') setAt(Math.max(0, picked - 1));
    else if (input === 's') { setByScore(!byScore); setAt(0); }
    else if (input === 'q' || key.escape) exit();
  });

  const head = (title: string, side: string) => h(Box, { borderStyle: 'round', borderColor: 'magenta', paddingX: 1, width: columns, justifyContent: 'space-between' }, h(Text, { bold: true }, title), h(Text, { dimColor: true }, side));
  if (open) {
    const report = reports.get(open.name);
    return h(Box, { flexDirection: 'column' },
      head(open.title, report ? `スロップ度 ${report.score}` : '診断中'),
      h(Box, { flexDirection: 'column', paddingX: 2, height: Math.min(rows, lines.length) }, ...lines.slice(top, top + rows).map((line, i) =>
        h(Text, { key: top + i, wrap: 'truncate', bold: line.startsWith('#'), ...(line.startsWith('#') ? { color: 'magenta' } : {}), ...(places.includes(top + i) ? { backgroundColor: 'yellow', color: 'black' } : {}) }, line || ' '))),
      typing || word ? h(Text, null, ' 探す: ', h(Text, { color: 'yellow' }, `${word}${typing ? '▏' : ''}`), word ? `　${places.length} 行` : '') : null,
      h(Text, { dimColor: true }, ` ${last ? Math.round(top / last * 100) : 100}%　上下で動く　スペースで次のページ　/ で探す　n と N で次と前　Esc で一覧へ`));
  }
  const start = Math.max(0, Math.min(picked - Math.floor(rows / 2), shown.length - rows));
  return h(Box, { flexDirection: 'column' },
    head('ai-slop 端末版', `${shown.length} 冊　${byScore ? 'スロップ度の高い順' : '名前の順'}`),
    query !== null && h(Text, null, ' 探す: ', h(Text, { color: 'yellow' }, `${query}▏`)),
    shown.length === 0 && h(Text, null, '  見つかりませんでした'),
    ...shown.slice(start, start + rows).map((one, i) => {
      const report = reports.get(one.name);
      const on = start + i === picked;
      return h(Box, { key: one.name, gap: 2 },
        h(Text, { ...(on ? { color: 'magenta', bold: true } : {}) }, `${on ? '❯' : ' '} ${one.name.padEnd(22)}`),
        report ? h(Text, { color: color(report.score) }, `${bar(report.score)} ${String(report.score).padStart(3)}`) : h(Text, { dimColor: true }, '診断中'));
    }),
    h(Text, { dimColor: true }, query === null ? ' 上下で選ぶ　Enter で読む　/ で探す　s で並べ替え　q で終わる' : ' 言葉を打つ　Enter で読む　Esc で探すのをやめる'));
}
