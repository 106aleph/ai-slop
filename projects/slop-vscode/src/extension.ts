import * as vscode from 'vscode';
import { excuse, fixAll, inspect, score, sections, slopify, verdict, type Hit, type Options } from './core.ts';
import { extra } from './rules.ts';

const SOURCE = 'スロップ';
const FIX_ALL = vscode.CodeActionKind.SourceFixAll.append('slop');
const LEVELS = { warning: vscode.DiagnosticSeverity.Warning, information: vscode.DiagnosticSeverity.Information, hint: vscode.DiagnosticSeverity.Hint };

interface Settings extends Options {
  enabled: boolean;
  lens: boolean;
  languages: string[];
  severity: vscode.DiagnosticSeverity;
}

function settings(scope?: vscode.ConfigurationScope): Settings {
  const all = vscode.workspace.getConfiguration('slop', scope);
  return {
    enabled: all.get('enabled', true),
    lens: all.get('lens', true),
    languages: all.get('languages', ['markdown', 'plaintext']),
    allow: all.get('allow', []),
    words: extra(all.get('words', {})),
    severity: LEVELS[all.get<keyof typeof LEVELS>('severity', 'information')] ?? LEVELS.information,
  };
}

/** テストが中を見るためのもの */
export interface Api {
  hits(uri: vscode.Uri): readonly Hit[];
  status(): string;
}

export function activate(context: vscode.ExtensionContext): Api {
  const lines = vscode.languages.createDiagnosticCollection('slop');
  const status = vscode.window.createStatusBarItem('slop.score', vscode.StatusBarAlignment.Right, 50);
  status.name = SOURCE;
  status.command = 'slop.next';
  const found = new Map<string, Hit[]>();
  const checked = new vscode.EventEmitter<void>();
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();

  const rangeOf = (document: vscode.TextDocument, { from, to }: Hit): vscode.Range => new vscode.Range(document.positionAt(from), document.positionAt(to));

  function check(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    const own = settings(document);
    // 大きすぎるものと、調べなくてよいものは、前の波線も消す
    if (document.isClosed || !own.enabled || !own.languages.includes(document.languageId) || document.getText().length > 500_000) {
      found.delete(key);
      lines.delete(document.uri);
    } else {
      const hits = inspect(document.getText(), document.languageId, own);
      found.set(key, hits);
      lines.set(document.uri, hits.map((hit) => {
        const line = new vscode.Diagnostic(rangeOf(document, hit), `「${hit.word}」。${hit.reason}。`, own.severity);
        line.source = SOURCE;
        return line;
      }));
    }
    checked.fire();
    show();
  }

  function show(): void {
    const document = vscode.window.activeTextEditor?.document;
    const hits = document && found.get(document.uri.toString());
    if (!document || !hits) return status.hide();
    const points = score(document.getText(), document.languageId, hits);
    status.text = `$(coffee) ${points} 点`;
    status.tooltip = `${verdict(points)}（${hits.length} か所）。押すと、次のスロップへ`;
    status.show();
  }

  // 打っている間は、手が止まるまで待つ
  function soon(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(waiting.get(key));
    waiting.set(key, setTimeout(() => {
      waiting.delete(key);
      check(document);
    }, 200));
  }

  const everything = (): void => vscode.workspace.textDocuments.forEach(check);

  const actions: vscode.CodeActionProvider = {
    provideCodeActions(document, range, { diagnostics, only }) {
      // 保存したときに直す設定なら、ここへ来る
      if (only && FIX_ALL.intersects(only)) {
        const before = document.getText();
        const { text, count } = fixAll(before, document.languageId, settings(document));
        if (!count) return [];
        const action = new vscode.CodeAction('スロップを、全部直す', FIX_ALL);
        action.edit = new vscode.WorkspaceEdit();
        action.edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(before.length)), text);
        return [action];
      }
      const hits = inspect(document.getText(), document.languageId, settings(document));
      const here = hits.filter((hit) => rangeOf(document, hit).intersection(range));
      const made = here.flatMap((hit) => {
        const list: vscode.CodeAction[] = [];
        const own = diagnostics.filter((line) => line.source === SOURCE && line.range.isEqual(rangeOf(document, hit)));
        if (hit.fix !== null) {
          const action = new vscode.CodeAction(hit.fix === '' ? `「${hit.word}」を消す` : `「${hit.fix.trim()}」にする`, vscode.CodeActionKind.QuickFix);
          action.edit = new vscode.WorkspaceEdit();
          action.edit.replace(document.uri, rangeOf(document, hit), hit.fix);
          action.diagnostics = own;
          action.isPreferred = true;
          list.push(action);
        }
        const word = hit.word.replace(/[、。\s]+$/u, '');
        const allow = new vscode.CodeAction(`「${word}」を、これからは見のがす`, vscode.CodeActionKind.QuickFix);
        allow.command = { command: 'slop.allow', title: allow.title, arguments: [word] };
        allow.diagnostics = own;
        list.push(allow);
        const sorry = excuse(document.getText(), document.languageId, hit);
        if (sorry) {
          const once = new vscode.CodeAction('わざと書いた、と印を付ける', vscode.CodeActionKind.QuickFix);
          once.edit = new vscode.WorkspaceEdit();
          once.edit.insert(document.uri, document.positionAt(sorry.at), sorry.mark);
          once.diagnostics = own;
          list.push(once);
        }
        return list;
      });
      if (here.length && hits.filter((hit) => hit.fix !== null).length > 1) {
        const all = new vscode.CodeAction('スロップを、全部直す', vscode.CodeActionKind.QuickFix);
        all.command = { command: 'slop.fixAll', title: all.title };
        made.push(all);
      }
      return made;
    },
  };

  const lenses: vscode.CodeLensProvider = {
    onDidChangeCodeLenses: checked.event,
    provideCodeLenses(document) {
      const own = settings(document);
      if (!own.enabled || !own.lens || !own.languages.includes(document.languageId)) return [];
      const text = document.getText();
      if (text.length > 500_000) return [];
      return sections(text, inspect(text, document.languageId, own)).filter(({ hits }) => hits.length).map(({ from, points, hits }) => {
        const at = document.positionAt(from);
        const full = Math.ceil(points / 10);
        return new vscode.CodeLens(new vscode.Range(at, at), { title: `${'█'.repeat(full)}${'░'.repeat(10 - full)} ${points} 点（${hits.length} か所）`, command: 'slop.show', arguments: [document.uri, hits[0]!.from, hits[0]!.to] });
      });
    },
  };

  const commands: Record<string, (...args: never[]) => unknown> = {
    async 'slop.fixAll'() {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return 0;
      const { document } = editor;
      const before = document.getText();
      const { text, count } = fixAll(before, document.languageId, settings(document));
      if (count) {
        // 1 回の「元に戻す」で戻る
        await editor.edit((edit) => edit.replace(new vscode.Range(document.positionAt(0), document.positionAt(before.length)), text));
      }
      const left = inspect(text, document.languageId, settings(document)).length;
      void vscode.window.setStatusBarMessage(`${count} か所を直しました${left ? `。${left} か所は、考えて直してください` : ''}`, 5000);
      return count;
    },
    'slop.next'() {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const hits = inspect(editor.document.getText(), editor.document.languageId, settings(editor.document));
      const at = editor.document.offsetAt(editor.selection.active);
      const next = hits.find((hit) => hit.from >= at && hit.to > at) ?? hits[0];
      if (!next) return void vscode.window.setStatusBarMessage('スロップは、ありません', 3000);
      const range = rangeOf(editor.document, next);
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    },
    async 'slop.show'(uri: vscode.Uri, from: number, to: number) {
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document, { selection: new vscode.Range(document.positionAt(from), document.positionAt(to)) });
    },
    async 'slop.slopify'() {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return false;
      const { document } = editor;
      const before = document.getText();
      // 何も選んでいなければ、全部
      const range = editor.selection.isEmpty ? new vscode.Range(document.positionAt(0), document.positionAt(before.length)) : editor.selection;
      const text = slopify(document.getText(range), document.languageId);
      if (text === document.getText(range)) return void vscode.window.setStatusBarMessage('スロップにできる文が、ありません', 3000);
      return editor.edit((edit) => edit.replace(range, text));
    },
    async 'slop.toggle'() {
      const all = vscode.workspace.getConfiguration('slop');
      await all.update('enabled', !all.get('enabled', true), vscode.ConfigurationTarget.Global);
    },
    async 'slop.allow'(word: string) {
      const all = vscode.workspace.getConfiguration('slop');
      const target = vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
      await all.update('allow', [...new Set([...all.get<string[]>('allow', []), word])], target);
    },
    async 'slop.report'() {
      const files = await vscode.workspace.findFiles('**/*.{md,mdx,txt}', '**/node_modules/**', 2000);
      const rows = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'スロップを数えています' }, () =>
        Promise.all(files.map(async (uri) => {
          const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
          const language = uri.path.endsWith('.txt') ? 'plaintext' : 'markdown';
          const hits = inspect(text, language, settings(uri));
          return { name: vscode.workspace.asRelativePath(uri), count: hits.length, points: score(text, language, hits) };
        })),
      );
      rows.sort((a, b) => b.points - a.points || b.count - a.count || a.name.localeCompare(b.name));
      const cell = (text: string): string => text.replace(/[\\|`[\]<>*_]/g, '\\$&');
      const text = ['# スロップの順位', '', `${rows.length} 個のファイルを調べました。`, '', '| 点 | 数 | ファイル |', '|---:|---:|---|', ...rows.map((row) => `| ${row.points} | ${row.count} | ${cell(row.name)} |`), ''].join('\n');
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'markdown', content: text }));
    },
  };

  context.subscriptions.push(
    lines,
    status,
    checked,
    vscode.languages.registerCodeLensProvider(['markdown', 'mdx'], lenses),
    vscode.languages.registerCodeActionsProvider({ scheme: '*' }, actions, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix, FIX_ALL] }),
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidChangeTextDocument(({ document }) => soon(document)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      const key = document.uri.toString();
      clearTimeout(waiting.get(key));
      waiting.delete(key);
      found.delete(key);
      lines.delete(document.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => event.affectsConfiguration('slop') && everything()),
    vscode.window.onDidChangeActiveTextEditor(show),
    { dispose: () => waiting.forEach((timer) => clearTimeout(timer)) },
    ...Object.entries(commands).map(([name, run]) => vscode.commands.registerCommand(name, run)),
  );
  everything();
  return { hits: (uri) => found.get(uri.toString()) ?? [], status: () => status.text };
}
