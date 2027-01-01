#!/usr/bin/env node
// エディターの中でスロップを見つける言語サーバー。標準入出力で話すので、LSP に対応したエディターならどれでも使える。
import { createConnection, TextDocuments, ProposedFeatures, TextDocumentSyncKind, CodeActionKind, DiagnosticSeverity, CodeActionTriggerKind, SymbolKind, type CodeAction, type DocumentSymbol, type TextEdit } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { Fix } from '../web/check/fix.ts';
import { inspect, outline, type Chapter } from './rules.ts';

const connection = createConnection(ProposedFeatures.all, process.stdin, process.stdout);
const documents = new TextDocuments(TextDocument);
const edit = (document: TextDocument, { from, to, text }: Fix): TextEdit => ({ range: { start: document.positionAt(from), end: document.positionAt(to) }, newText: text });

connection.onInitialize(() => ({
  serverInfo: { name: 'ai-slop' },
  capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.SourceFixAll] },
    codeLensProvider: {},
    hoverProvider: true,
    documentSymbolProvider: true,
  },
}));

documents.onDidChangeContent(async ({ document }) => {
  const { version } = document;
  const { findings } = await inspect(document.getText());
  // 調べている間に書き換わっていたら、古い結果は出さない
  if (documents.get(document.uri)?.version !== version) return;
  await connection.sendDiagnostics({
    uri: document.uri, version,
    diagnostics: findings.map(({ from, to, kind, message }) => ({ range: { start: document.positionAt(from), end: document.positionAt(to) }, severity: DiagnosticSeverity.Information, source: 'スロップ', code: kind, message })),
  });
});
documents.onDidClose(({ document }) => connection.sendDiagnostics({ uri: document.uri, diagnostics: [] }));

connection.onCodeAction(async ({ textDocument, range, context }) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const { findings } = await inspect(document.getText());
  const fixes = findings.flatMap(({ fix }) => fix ? [fix] : []);
  const [start, end] = [document.offsetAt(range.start), document.offsetAt(range.end)];
  const wants = (kind: string) => !context.only || context.only.some((only) => kind === only || kind.startsWith(`${only}.`));
  const actions: CodeAction[] = [];
  if (wants(CodeActionKind.QuickFix)) {
    for (const fix of fixes.filter(({ from, to }) => from <= end && to >= start)) actions.push({ title: fix.title, kind: CodeActionKind.QuickFix, edit: { changes: { [textDocument.uri]: [edit(document, fix)] } } });
  }
  // 保存のたびに勝手に消さないよう、頼まれたときだけ
  if (fixes.length > 0 && wants(CodeActionKind.SourceFixAll) && context.triggerKind !== CodeActionTriggerKind.Automatic) {
    actions.push({ title: `消せるスロップを全部消す（${fixes.length} か所）`, kind: CodeActionKind.SourceFixAll, edit: { changes: { [textDocument.uri]: fixes.map((fix) => edit(document, fix)) } } });
  }
  return actions;
});

connection.onCodeLens(async ({ textDocument }) => {
  const document = documents.get(textDocument.uri);
  if (!document?.getText().trim()) return [];
  const { score, verdict } = await inspect(document.getText());
  return [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, command: { title: `スロップ度 ${score}: ${verdict}`, command: '' } }];
});

connection.onHover(async ({ textDocument, position }) => {
  const document = documents.get(textDocument.uri);
  if (!document) return null;
  const at = document.offsetAt(position);
  const found = (await inspect(document.getText())).findings.find(({ from, to }) => from <= at && at < to);
  return found ? { contents: { kind: 'markdown', value: `**${found.kind}**\n\n${found.message}` } } : null;
});

connection.onDocumentSymbol(async ({ textDocument }) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const at = (from: number, to: number) => ({ start: document.positionAt(from), end: document.positionAt(to) });
  const symbol = ({ title, from, to, titleTo, score, children }: Chapter): DocumentSymbol => ({ name: title, detail: `スロップ度 ${score}`, kind: SymbolKind.String, range: at(from, to), selectionRange: at(from, titleTo), children: children.map(symbol) });
  return (await outline(document.getText())).map(symbol);
});

documents.listen(connection);
connection.listen();
