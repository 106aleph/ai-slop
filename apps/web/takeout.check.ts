// 本館の部屋を全部持って帰って、館の外で、部品を入れて、組み立てて、テストする。CI が動かす。
// 使い方: node web/takeout.check.ts [部屋の名前...]
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ROOMS } from './shared/rooms.ts';
import { takeout } from './takeout.ts';

const run = promisify(execFile);
const bag = mkdtempSync(join(tmpdir(), 'takeout-'));
const todo = process.argv.length > 2 ? process.argv.slice(2) : ROOMS.map(({ page }) => page.replace('.html', ''));

async function carry() {
  for (let room = todo.shift(); room; room = todo.shift()) {
    const cwd = join(bag, room);
    takeout(room, cwd);
    if (!existsSync(join(cwd, 'package.json'))) { console.log(`✓ ${room}（組み立てなくても開く）`); continue; }
    try {
      for (const step of [['install', '--no-audit', '--no-fund', '--prefer-offline'], ['run', 'build'], ['test']]) await run('npm', step, { cwd, maxBuffer: 1e8, shell: process.platform === 'win32' });
      for (const page of ['index.html', 'licenses.html']) if (!existsSync(join(cwd, 'dist', page))) throw new Error(`dist/${page} がありません`);
      console.log(`✓ ${room}`);
    } catch (error) {
      const { stdout = '', stderr = '', message } = error as Error & { stdout?: string; stderr?: string };
      console.error(`✗ ${room}\n${message}\n${stdout}\n${stderr}`);
      process.exitCode = 1;
    }
  }
}
await Promise.all([carry(), carry(), carry(), carry()]);
if (process.env.KEEP) console.log(bag); else rmSync(bag, { recursive: true, force: true });
