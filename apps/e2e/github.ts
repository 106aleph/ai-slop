// GitHub の代わりに、手元のファイルを返す。テストのたびに GitHub に聞くと、断られるため。
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test as base } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tree = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 1e7 }).trim().split('\n')
  .map((path) => ({ path, type: 'blob', size: statSync(root + path, { throwIfNoEntry: false })?.size ?? 0 }));
const headers = { 'access-control-allow-origin': '*' };

export const test = base.extend<{ quiet: void }>({
  // 画面のどこかでエラーが出たら、見た目が合っていても失敗にする
  quiet: [async ({ page, context }, use) => {
    await context.route('https://api.github.com/**', (route) => route.fulfill({ json: { tree }, headers }));
    // 古い順に、機能、修正、文書。ページをめくると、2 ページ目からは空
    await context.route('https://api.github.com/repos/*/*/commits?**', (route) => route.fulfill({ headers, json: route.request().url().endsWith('page=1') ? ['docs: 説明を書く', 'fix: 直す', 'feat: 作る'].map((message, i) => ({ sha: String(i + 3).repeat(40), commit: { message, author: { date: '2027-01-01T00:00:00Z' } } })) : [] }));
    await context.route('https://raw.githubusercontent.com/**', (route) => {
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
