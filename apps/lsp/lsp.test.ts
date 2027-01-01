import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { CodeAction, Diagnostic, DocumentSymbol } from 'vscode-languageserver';

// エディターのふりをして話しかける
const server = spawn(process.execPath, [fileURLToPath(new URL('server.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'] });
const editor = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
const waiting: ((found: { version: number; diagnostics: Diagnostic[] }) => void)[] = [];
editor.onNotification('textDocument/publishDiagnostics', (found) => waiting.shift()?.(found));
editor.listen();
const next = () => new Promise<{ version: number; diagnostics: Diagnostic[] }>((resolve) => waiting.push(resolve));
const uri = 'file:///memo.md';
const all = { start: { line: 0, character: 0 }, end: { line: 99, character: 0 } };
const text = '# メモ\nたぶん、これは革新的です。🎉念のため確認します。\n`たぶん` はコードです。\n以上が要点と言えるでしょう。\n';

test.before(async () => {
  await editor.sendRequest('initialize', { processId: process.pid, rootUri: null, capabilities: {} });
  await editor.sendNotification('initialized', {});
});
test.after(async () => { await editor.sendRequest('shutdown'); await editor.sendNotification('exit'); await once(server, 'exit'); editor.dispose(); });

test('スロップに波線が付き、コードの中には付かない', async () => {
  const found = next();
  await editor.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'markdown', version: 1, text } });
  const document = TextDocument.create(uri, 'markdown', 1, text);
  assert.deepEqual((await found).diagnostics.map(({ range, code }) => [document.getText(range), code]), [['たぶん', '逃げ'], ['革新的', '中身のない言葉'], ['念のため', '中身のない言葉'], ['と言えるでしょう', '中身のない言葉']]);
});

test('全部直すと、読める文が残る', async () => {
  const actions = await editor.sendRequest<CodeAction[]>('textDocument/codeAction', { textDocument: { uri }, range: all, context: { diagnostics: [] } });
  assert.deepEqual(actions.map(({ title }) => title), ['「たぶん」を消す', '「念のため」を消す', '「です」と言い切る', '消せるスロップを全部消す（3 か所）']);
  const fixed = TextDocument.applyEdits(TextDocument.create(uri, 'markdown', 1, text), actions.at(-1)!.edit!.changes![uri]!);
  assert.equal(fixed, '# メモ\nこれは革新的です。🎉確認します。\n`たぶん` はコードです。\n以上が要点です。\n');
});

test('保存のときなど、勝手に動く場面では、全部は消さない', async () => {
  const actions = await editor.sendRequest<CodeAction[]>('textDocument/codeAction', { textDocument: { uri }, range: all, context: { diagnostics: [], only: ['source.fixAll'], triggerKind: 2 } });
  assert.deepEqual(actions, []);
});

test('ファイルの先頭にスロップ度が出て、言葉に合わせると理由が出る', async () => {
  const [lens] = await editor.sendRequest<{ command: { title: string } }[]>('textDocument/codeLens', { textDocument: { uri } });
  assert.match(lens!.command.title, /^スロップ度 \d+: /);
  const hover = await editor.sendRequest<{ contents: { value: string } }>('textDocument/hover', { textDocument: { uri }, position: { line: 1, character: 1 } });
  assert.match(hover.contents.value, /逃げ/);
  assert.equal(await editor.sendRequest('textDocument/hover', { textDocument: { uri }, position: { line: 0, character: 0 } }), null);
});

test('目次に、見出しごとのスロップ度が出る', async () => {
  const book = 'file:///book.md';
  const found = next();
  await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: book, languageId: 'markdown', version: 1, text: '# 題\n## 一\nたぶん完璧です。申し訳ありません。\n### 細かい話\n```\n# 偽物\n```\n## 二\n雨です。\n風です。\n晴れです。\n' } });
  await found;
  const [top, ...more] = await editor.sendRequest<DocumentSymbol[]>('textDocument/documentSymbol', { textDocument: { uri: book } });
  assert.equal(more.length, 0);
  assert.deepEqual(top!.children!.map(({ name, children }) => [name, children!.map((one) => one.name)]), [['一', ['細かい話']], ['二', []]]);
  const score = (one: DocumentSymbol) => Number(one.detail!.match(/^スロップ度 (\d+)$/)![1]);
  assert.ok(score(top!.children![0]!) > 0 && score(top!.children![1]!) === 0);
  assert.deepEqual(top!.children![0]!.range, { start: { line: 1, character: 0 }, end: { line: 7, character: 0 } });
});

test('書き換えると、指摘も変わる', async () => {
  const found = next();
  await editor.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: '雨が降りました。' }] });
  assert.deepEqual(await found, { uri, version: 2, diagnostics: [] });
});
