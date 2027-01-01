// 拡張機能を本当に入れて、よそのページで使ってみる。
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { unzipSync, strFromU8 } from 'fflate';
import { readFileSync } from 'node:fs';

test('拡張機能: 線を引いて、消して、元に戻せる', async ({ browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', '拡張機能を入れて試せるのは Chromium だけ');
  const folder = mkdtempSync(join(tmpdir(), 'slop-marker-'));
  // 公開している zip の中身を、そのまま使う
  for (const [name, data] of Object.entries(unzipSync(readFileSync(new URL('../../docs/slop-marker.zip', import.meta.url))))) {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    // ツールバーのボタンはテストから押せない。押したときにもらえる許可だけ、先に渡しておく
    writeFileSync(join(folder, name), name.endsWith('manifest.json') ? JSON.stringify({ ...JSON.parse(strFromU8(data)), host_permissions: ['http://localhost/*'] }) : data);
  }
  const extension = join(folder, 'slop-marker');
  const context = await chromium.launchPersistentContext('', { channel: process.env.CHROME ? undefined : 'chromium', executablePath: process.env.CHROME, args: ['--no-sandbox', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  try {
    const list = await context.newPage();
    await list.goto('chrome://extensions');
    const id = (await list.locator('extensions-item').first().getAttribute('id'))!;
    await list.close();
    const page = await context.newPage();
    await page.route('**/memo.html', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>メモ</title><p>たぶん、これは<b>革新</b>的です。<p>念のため、もう一度確認します。<pre>たぶん</pre><p hidden>たぶん</p>' }));
    await page.goto(`${baseURL}memo.html`);
    const popup = await context.newPage();
    const errors: string[] = [];
    popup.on('pageerror', (error) => errors.push(error.message));
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await expect(popup.locator('#status')).toHaveText('このページは読めません。ふつうのページで開いてください。');
    const press = async (name: string) => { await page.bringToFront(); await popup.getByRole('button', { name }).evaluate((button: HTMLButtonElement) => button.click()); };
    await press('もう一度調べる');
    // 隠れている文字と、コードの中は数えない。太字をまたぐ言葉は数える
    await expect(popup.locator('#status')).toHaveText('3 か所に引きました。');
    await expect(popup.locator('#kinds li').first()).toHaveText('逃げ 1 か所');
    await press('逃げ');
    await expect(popup.locator('#status')).toHaveText('2 か所に引きました。');
    await press('逃げ');
    await expect(popup.locator('#status')).toHaveText('3 か所に引きました。');
    await press('次のところへ');
    await expect(popup.locator('#status')).toHaveText('3 か所のうちの 1 か所目です。');
    await press('消せるものを消す');
    await expect(popup.locator('#status')).toHaveText('2 か所を消しました。');
    await expect(page.locator('p').nth(0)).toHaveText('これは革新的です。');
    await expect(page.locator('p').nth(1)).toHaveText('もう一度確認します。');
    await expect(page.locator('pre')).toHaveText('たぶん');
    await press('もう一度調べる');
    await expect(popup.locator('#status')).toHaveText('1 か所に引きました。');
    await press('消せるものを消す');
    await expect(popup.locator('#status')).toHaveText('そのまま消せる言葉は、ありませんでした。');
    await popup.locator('#restore').evaluate((button: HTMLButtonElement) => button.click());
    await expect(page.locator('p').nth(0)).toHaveText('たぶん、これは革新的です。');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
