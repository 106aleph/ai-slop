// 本物の VS Code を取ってきて、中でテストを動かす
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

const folder = await mkdtemp(join(tmpdir(), 'slop-vscode-'));
await writeFile(join(folder, 'a.md'), '# 話\n\n念のため、確認しました。堅牢です。\n');
await writeFile(join(folder, 'b.md'), '雨が降った。\n');
await runTests({
  extensionDevelopmentPath: resolve('.'),
  extensionTestsPath: resolve('dist/inside.cjs'),
  launchArgs: [folder, '--disable-extensions', '--disable-gpu', '--user-data-dir', join(folder, '.data')],
});
