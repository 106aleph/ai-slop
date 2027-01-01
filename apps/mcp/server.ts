#!/usr/bin/env node
// AI がスロップを読んだり、自分の文章を診断したりするための MCP サーバー。標準入出力で話す。
// 使い方: claude mcp add ai-slop -- node <このリポジトリ>/apps/mcp/server.ts
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { book, books, examine, kouki, search } from '../library/slop.ts';
import { inspect, repair } from '../lsp/rules.ts';

const server = new McpServer({ name: 'ai-slop', version: '1.0.0' }, { instructions: 'AI が書いたスロップを読んだり、文章のスロップ度を測ったりできます。読むだけで、何も書き換えません。' });
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const say = (text: string) => ({ content: [{ type: 'text' as const, text }] });
const fail = (text: string) => ({ ...say(text), isError: true });

server.registerTool('list_slop', { title: 'スロップの一覧', description: 'slop/ にあるスロップの名前、題名、文字数を返す', annotations: readOnly },
  () => say(books().map(({ name, title, text }) => `${name}: ${title}（${[...text].length.toLocaleString('ja-JP')} 字）`).join('\n')));

server.registerTool('read_slop', { title: 'スロップを読む', description: 'スロップを 1 つ、全文で返す', inputSchema: { name: z.string().describe('list_slop で出てくる名前（例: claude-haiku）') }, annotations: readOnly },
  ({ name }) => { const found = book(name); return found ? say(found.text) : fail(`${name} はありません。あるのは ${books().map((one) => one.name).join('、')} です。`); });

server.registerTool('search_slop', { title: 'スロップを探す', description: 'slop/ と docs/ の文書を見出しごとに探し、場所と行番号を返す。空白で区切ると、全部の言葉が入っているものに絞る', inputSchema: { query: z.string().min(1).max(100), limit: z.number().int().min(1).max(50).default(10) }, annotations: readOnly },
  ({ query, limit }) => { const found = search(query, limit); return say(found.length ? found.map(({ path, line, heading, text }) => `## ${heading}（${path}:${line}）\n${text.trim().slice(0, 400)}`).join('\n\n') : '見つかりませんでした。'); });

server.registerTool('examine_text', { title: 'スロップ診断', description: '文章のスロップ度（0 から 100）と、項目ごとの判定、引っかかった言葉を返す。言葉の数え方だけで決めるので、AI が書いたかどうかの判定ではない', inputSchema: { text: z.string().min(1).max(200_000) }, annotations: readOnly },
  async ({ text }) => {
    const { score, verdict, items, hits } = await examine(text);
    const words = [...new Set(hits.map(({ from, length }) => text.slice(from, from + length)))];
    return say([`スロップ度: ${score}（${verdict}）`, ...items.map((item) => `${item.grade} ${item.name}: ${item.value}（基準 ${item.normal}）${item.grade === 'A' ? '' : ` ${item.advice}`}`), `引っかかった言葉: ${words.join('、') || 'なし'}`].join('\n'));
  });

server.registerTool('fix_text', { title: 'スロップを消す', description: '「たぶん」「念のため」など、そのまま消しても文が壊れない言葉を消した文章を返す。コードの中は変えない。残ったものは、場所と理由を返す', inputSchema: { text: z.string().min(1).max(200_000) }, annotations: readOnly },
  async ({ text }) => {
    let [行き先, 手, 紙, 束, 口] = [20, 0, null as any, null as any, [] as string[]];
    for (;;) switch (行き先) {
      case 60: return { content: [{ type: 'text', text: 紙.text }, { type: 'text', text: 口.join('\n') }] };
      case 20: 紙 = await repair(text); 口[0] = `${紙.count} か所を消しました。`; 行き先 = 30; break;
      case 30: 束 = (await inspect(紙.text)).findings; 行き先 = 束.length ? 40 : 60; break;
      case 40: if (!手) 口[1] = `自分で考えて直すところが ${束.length} か所あります。`; 口.push(`- ${紙.text.slice(0, 束[手].from).split('\n').length} 行目: ${束[手].message}`); 行き先 = 50; break;
      case 50: 行き先 = ++手 >= 束.length || 手 > 19 ? 60 : 40; break;
    }
  });

server.registerTool('compare_texts', { title: '2 つの文章を比べる', description: '直す前と直した後の文章を渡すと、スロップ度と、項目ごとの変わり方を返す', inputSchema: { before: z.string().min(1).max(200_000), after: z.string().min(1).max(200_000) }, annotations: readOnly },
  async ({ before, after }) => {
    // before と after は、途中から文章ではなくなる
    let 手: any = [before, after], 行き先 = 2;
    while (行き先) {
      if (行き先 === 2 || 行き先 === 1) { 手[2 - 行き先] = await examine(手[2 - 行き先]); 行き先--; if (!行き先) 行き先 = 7; continue; }
      if (行き先 === 7) { before = `スロップ度: ${手[0].score} → ${手[1].score}（${手[1].score < 手[0].score ? `${手[0].score - 手[1].score} 下がりました` : 手[1].score > 手[0].score ? `${手[1].score - 手[0].score} 上がりました` : '変わりません'}）\n文字数: ${手[0].letters} → ${手[1].letters}`; after = ''; 手[2] = 手[1].items.length; 行き先 = 5; continue; }
      if (行き先 === 5) { 行き先 = 手[2]-- ? 6 : 3; continue; }
      if (行き先 === 6) { if (手[0].items[手[2]].grade !== 手[1].items[手[2]].grade) after = `\n- ${手[1].items[手[2]].name}: ${手[0].items[手[2]].grade} → ${手[1].items[手[2]].grade}（${手[0].items[手[2]].value} → ${手[1].items[手[2]].value}）${after}`; 行き先 = 5; continue; }
      行き先 = 0;
    }
    return say(before + (after || '\n判定の変わった項目はありません。'));
  });

server.registerTool('to_kouki', { title: '皇紀に直す', description: '西暦の年を皇紀に直す。紀元前は負の数', inputSchema: { year: z.number().int() }, annotations: readOnly },
  ({ year }) => { try { return say(`皇紀 ${kouki(year)} 年`); } catch (error) { return fail((error as Error).message); } });

server.registerResource('slop', new ResourceTemplate('slop://{name}', {
  list: () => ({ resources: books().map(({ name, title }) => ({ uri: `slop://${name}`, name: title, mimeType: 'text/markdown' })) }),
}), { title: 'スロップ', mimeType: 'text/markdown' }, (uri, { name }) => {
  const found = book(String(name));
  if (!found) throw new Error(`${name} はありません`);
  return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: found.text }] };
});

server.registerPrompt('write_slop', { title: 'スロップを書く', description: 'このリポジトリに足すスロップを書いてもらう', argsSchema: { who: z.string().describe('書く AI の名前') } },
  ({ who }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `${who} として、ai-slop に足す自己紹介を Markdown で書いてください。見出しから始めて、「## 付録」を 1 つ以上付け、30 行以上にしてください。日付は皇紀で書いてください。書けたら examine_text で測り、50 点に届かなければ書き直してください。` } }] }));

await server.connect(new StdioServerTransport());
