// GitHub の代わりに、手元のファイルを返す。テストのたびに GitHub に聞くと、断られるため。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test as base } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tree = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 1e7 }).trim().split('\n')
  .map((path) => ({ path, type: 'blob', size: statSync(root + path, { throwIfNoEntry: false })?.size ?? 0 }));
const headers = { 'access-control-allow-origin': '*' };

let made: Buffer | undefined;
function failures(): Buffer {
  if (made) return made;
  const path = join(mkdtempSync(join(tmpdir(), 'failures-')), 'failures.sqlite');
  const script = `const { open } = await import(process.argv[1]);
    const db = await open(process.argv[2]);
    const add = db.prepare("INSERT INTO failures (job, run, at, workflow, name, step, kind, reason, log, branch, sha, title, event, url, fixed_at, fixed_sha, fixed_title) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'push', 'https://github.com/106aleph/ai-slop', ?, ?, ?)");
    add.run(1, 1, '2026-12-31T15:00:00Z', 'Web', 'web', '中身を試す', 'テスト', '魚がわかる\\nREADME がない', 'ログの中の水そう ' + 'とても長い行'.repeat(60), 'a', 'aaa', 'feat: 水族館', '2026-12-31T15:20:00Z', 'bbb', 'fix: 直した');
    add.run(2, 2, '2026-12-31T16:00:00Z', 'Lint', 'syntax', 'Shell check', 'シェルの書き方', 'SC2086 (info): Double quote', '', 'b', 'ccc', 'docs: 説明', null, null, null);
    add.run(3, 3, '2026-12-31T14:00:00Z', 'Screens', 'open', 'Run bash admin/open.sh', '自分で止めた', '106aleph の名義で止めた\\n始めてから 17 分', '', 'c', 'ddd', 'fix: 閲覧者', '2026-12-31T14:30:00Z', 'ddd', 'fix: 閲覧者');`;
  execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', script, pathToFileURL(`${root}scripts/failures.mjs`).href, path]);
  return made = readFileSync(path);
}

export const test = base.extend<{ quiet: void }>({
  // 画面のどこかでエラーが出たら、見た目が合っていても失敗にする
  quiet: [async ({ page, context }, use) => {
    await context.route('https://api.github.com/**', (route) => route.fulfill({ json: { tree }, headers }));
    // 古い順に、機能、修正、文書。ページをめくると、2 ページ目からは空
    await context.route('https://api.github.com/repos/*/*/commits?**', (route) => route.fulfill({ headers, json: route.request().url().endsWith('page=1') ? ['docs: 説明を書く', 'fix: 直す', 'feat: 作る'].map((message, i) => ({ sha: String(i + 3).repeat(40), commit: { message, author: { date: '2027-01-01T00:00:00Z' } } })) : [] }));
    await context.route('https://raw.githubusercontent.com/**', (route) => {
      // 落下記録は ci-failures ブランチにある。同じ作り方をした、小さいものを返す
      if (route.request().url().includes('/ci-failures/')) return route.fulfill({ body: failures(), headers, contentType: 'application/octet-stream' });
      const path = decodeURIComponent(new URL(route.request().url()).pathname.split('/main/')[1]!);
      return route.fulfill({ body: readFileSync(root + path), headers, contentType: 'text/plain; charset=utf-8' });
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };
