import { expect, test } from '@playwright/test';

// ネットワークを切る操作が Service Worker まで届くのは、Chromium だけ
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium だけで試す');

test('一度開けば、つながらないときも全部の階が開く', async ({ page, context }) => {
  await page.goto('');
  await expect(page.getByText('全部の階を、つながっていないときも開けます')).toBeVisible({ timeout: 20_000 });
  await context.setOffline(true);
  for (const [name, title] of [['', '館内案内'], ['reserve.html', '動作確認 予約申込書'], ['check.html', 'スロップ診断'], ['search.html?q=スロップ', 'スロップ検索'], ['city.html', 'スロップの街'], ['game.html', 'スロップ落とし'], ['radio.html', 'スロップ放送局'], ['vending.html', 'スロップ自販機'], ['handwriting.html', '筆跡鑑定'], ['culture.html', 'スロップ培養'], ['stamps.html', 'スタンプラリー'], ['language.html', 'スロップ語'], ['phone.html', 'スロップ糸電話'], ['aquarium.html', 'スロップ水族館'], ['marker.html', 'スロップ蛍光ペン'], ['mahjong.html', '3D麻雀'], ['admin.html', '']] as const) {
    await page.goto(name);
    await expect(page.locator('h1').first(), name).toContainText(title);
  }
  // 診断は、つながっていなくても最後まで動く
  await page.goto('check.html');
  await page.getByLabel('検体').fill('たぶん、いい感じです。');
  await expect(page.locator('.score b')).toHaveText(/\d+/);
  const response = await page.goto('ない.html');
  expect(response?.status()).toBe(503);
  await expect(page.getByText('まだ持っていませんでした')).toBeVisible();
});

test('ホーム画面に置くための情報がそろっている', async ({ page }) => {
  await page.goto('');
  const manifest = await page.request.get('app.webmanifest').then((response) => response.json());
  for (const { src, sizes } of manifest.icons) {
    const image = await page.request.get(src);
    expect(image.status()).toBe(200);
    expect(`${(await image.body()).readUInt32BE(16)}x${(await image.body()).readUInt32BE(20)}`).toBe(sizes);
  }
});
