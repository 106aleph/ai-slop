// 本館の部屋を全部持って帰って、館の外で、部品を入れて、組み立てて、テストする。CI が動かす。
// 使い方: node web/takeout.check.ts [部屋の名前...]
// PACK に場所を書くと、組み立てたページを room-名前/ に残す（scripts/pack.sh が、リリースに付けるために使う）
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ROOMS } from './shared/rooms.ts';
import { takeout } from './takeout.ts';

const run = promisify(execFile);
const bag = mkdtempSync(join(tmpdir(), 'takeout-'));
/** 組み立てた部屋を、LICENSE と説明といっしょに置く */
function keep(room: string, from: string) {
  if (!process.env.PACK) return;
  const to = join(process.env.PACK, `room-${room}`);
  cpSync(from, to, { recursive: true });
  cpSync(join(bag, room, 'LICENSE'), join(to, 'LICENSE'));
  // もう組み立ててあるので、説明は開き方だけにする。麻雀と図は、ほかのファイルを読みに行くので、配らないと動かない
  const [title, ...rest] = readFileSync(join(bag, room, 'README.md'), 'utf8').split('\n\n');
  const serve = ['mahjong', 'ci'].includes(room) ? 'この中で `python3 -m http.server 8000 --bind 127.0.0.1` を動かして、<http://localhost:8000/> を開いてください。' : '`index.html` を、そのままブラウザーで開けます。';
  writeFileSync(join(to, 'README.md'), `${[title, ...rest.slice(0, 2), serve, ...rest.filter((part) => /ライセンス|重みは|たまりません/.test(part)).map((part) => part.trim())].join('\n\n')}\n`);
}
const todo = process.argv.length > 2 ? process.argv.slice(2) : ROOMS.map(({ page }) => page.replace('.html', ''));

async function carry() {
  for (let room = todo.shift(); room; room = todo.shift()) {
    const cwd = join(bag, room);
    takeout(room, cwd);
    if (!existsSync(join(cwd, 'package.json'))) { keep(room, cwd); console.log(`✓ ${room}（組み立てなくても開く）`); continue; }
    try {
      for (const step of [['install', '--no-audit', '--no-fund', '--prefer-offline'], ['run', 'build'], ['test']]) await run('npm', step, { cwd, maxBuffer: 1e8, shell: process.platform === 'win32' });
      for (const page of ['index.html', 'licenses.html']) if (!existsSync(join(cwd, 'dist', page))) throw new Error(`dist/${page} がありません`);
      keep(room, join(cwd, 'dist'));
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
