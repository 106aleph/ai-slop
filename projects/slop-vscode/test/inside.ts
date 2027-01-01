// VS Code の中で動くテスト
import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { Api } from '../src/extension.ts';

async function until(what: string, check: () => unknown): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.fail(`待っても、そうなりませんでした: ${what}`);
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<Api>('aleph.slop-vscode');
  assert.ok(extension, '入っている');
  const api = await extension.activate();
  const [file] = await vscode.workspace.findFiles('a.md');
  const document = await vscode.workspace.openTextDocument(file!);
  const editor = await vscode.window.showTextDocument(document);

  const lines = (): vscode.Diagnostic[] => vscode.languages.getDiagnostics(document.uri).filter((line) => line.source === 'スロップ');
  await until('波線が 2 本', () => lines().length === 2);
  assert.match(lines()[0]!.message, /念のため/);
  assert.equal(lines()[0]!.range.start.line, 2);
  await until('点数が出る', () => /\d+ 点/.test(api.status()));
  assert.equal(api.hits(document.uri).length, 2);

  await vscode.commands.executeCommand('slop.next');
  assert.equal(document.getText(editor.selection), '念のため、');
  const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', document.uri, editor.selection);
  const fix = actions.find((action) => action.title === '「念のため、」を消す');
  assert.ok(fix?.edit, actions.map((action) => action.title).join());
  await vscode.workspace.applyEdit(fix.edit);
  assert.ok(document.getText().includes('\n確認しました。'));
  await until('波線が減る', () => lines().length === 1);

  await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), 'たぶん、一応、雨。\n'));
  await until('波線がふえる', () => lines().length === 3);
  assert.equal(await vscode.commands.executeCommand('slop.fixAll'), 2);
  assert.ok(document.getText().startsWith('雨。\n'));
  await vscode.commands.executeCommand('undo');
  assert.ok(document.getText().startsWith('たぶん、一応、雨。\n'), '1 回で戻る');

  const lens = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', document.uri, 9);
  assert.match(lens.find((one) => one.command?.command === 'slop.show')!.command!.title, /^█.* \d+ 点（1 か所）$/);
  const [all] = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', document.uri, new vscode.Range(0, 0, 0, 0), 'source.fixAll.slop');
  assert.ok(all?.edit, '保存したときに直せる');

  const before = document.getText();
  editor.selection = new vscode.Selection(0, 0, 0, 0);
  await vscode.commands.executeCommand('slop.slopify');
  assert.match(document.getText(), /いかがでしたか。\s*$/);
  await vscode.commands.executeCommand('undo');
  assert.equal(document.getText(), before);

  await vscode.commands.executeCommand('slop.allow', 'たぶん');
  await until('見のがす', () => !lines().some((line) => line.message.includes('たぶん')));
  await vscode.commands.executeCommand('slop.toggle');
  await until('消す', () => lines().length === 0);
  await vscode.commands.executeCommand('slop.toggle');
  await until('また出す', () => lines().length > 0);

  await vscode.commands.executeCommand('slop.report');
  const report = vscode.window.activeTextEditor!.document.getText();
  assert.match(report, /2 個のファイル/);
  assert.ok(report.indexOf('a.md') < report.indexOf('b.md'), report);
  console.log('VS Code の中のテストが、全部通りました');
}
