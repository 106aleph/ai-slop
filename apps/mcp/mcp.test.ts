import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

type Reply = { content: { text: string }[]; isError?: boolean };
const client = new Client({ name: 'test', version: '0' });
test.before(() => client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('server.ts', import.meta.url))] })));
test.after(() => client.close());
const call = async (name: string, args = {}) => { const { content, isError } = await client.callTool({ name, arguments: args }) as Reply; return { text: content[0]!.text, isError: isError ?? false }; };

test('道具が 7 つあり、どれも読むだけだと名乗る', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ['compare_texts', 'examine_text', 'fix_text', 'list_slop', 'read_slop', 'search_slop', 'to_kouki']);
  assert.ok(tools.every(({ annotations }) => annotations?.readOnlyHint));
});

test('一覧から選んで、全文を読める', async () => {
  assert.match((await call('list_slop')).text, /^claude-haiku: .+（[\d,]+ 字）$/m);
  assert.match((await call('read_slop', { name: 'claude-haiku' })).text, /^# /);
});

test('一覧にないものは読ませない', async () => {
  for (const name of ['../package', '../../etc/passwd', 'ない', '']) assert.equal((await call('read_slop', { name })).isError, true, name);
});

test('探す、診断する、皇紀に直す', async () => {
  assert.match((await call('search_slop', { query: '縦読み' })).text, /slop\/akeome\.md:\d+/);
  assert.equal((await call('search_slop', { query: '絶対にない言葉の列' })).text, '見つかりませんでした。');
  assert.match((await call('examine_text', { text: 'たぶん完璧です。' })).text, /^スロップ度: \d+（.+）[^]*引っかかった言葉: たぶん、完璧$/);
  assert.equal((await call('to_kouki', { year: 2027 })).text, '皇紀 2687 年');
  assert.equal((await call('to_kouki', { year: -660 })).text, '皇紀 1 年');
  assert.equal((await call('to_kouki', { year: 0 })).isError, true);
});

test('消せるスロップを消して、残りを教える', async () => {
  const { content } = await client.callTool({ name: 'fix_text', arguments: { text: '# 題\nたぶん、念のため雨です。\n`たぶん` はコードです。\n革新的です。' } }) as Reply;
  assert.equal(content[0]!.text, '# 題\n雨です。\n`たぶん` はコードです。\n革新的です。');
  assert.match(content[1]!.text, /^2 か所を消しました。\n自分で考えて直すところが 1 か所あります。\n- 4 行目: 中身のない言葉: 「革新的」/);
  assert.match(((await client.callTool({ name: 'fix_text', arguments: { text: '雨です。' } })) as Reply).content[1]!.text, /^0 か所を消しました。$/);
});

test('直す前と後を比べる', async () => {
  const before = 'たぶん完璧です。申し訳ありません。';
  const { text } = await call('compare_texts', { before, after: '雨です。' });
  assert.match(text, /^スロップ度: \d+ → 0（\d+ 下がりました）\n文字数: 17 → 4\n- 逃げ.+: D → A/);
  assert.match((await call('compare_texts', { before, after: before })).text, /変わりません[^]*判定の変わった項目はありません/);
});

test('リソースとプロンプトも使える', async () => {
  const { resources } = await client.listResources();
  const { contents } = await client.readResource({ uri: resources.find(({ uri }) => uri === 'slop://muse')!.uri });
  assert.match((contents[0] as { text: string }).text, /^# Muse/);
  const { messages } = await client.getPrompt({ name: 'write_slop', arguments: { who: 'Muse' } });
  assert.match((messages[0]!.content as { text: string }).text, /^Muse として/);
});
