import { expect, test } from '@playwright/test';
import { start } from '../yosegaki/server.ts';

test('寄せ書き: 2 人で書くと、お互いの言葉が届く', async ({ browser }) => {
  const room = await start({ file: null });
  const url = `http://localhost:${room.port}/`;
  try {
    const [a, b] = await Promise.all([1, 2].map(async () => (await browser.newContext()).newPage()));
    await a!.goto(url);
    await b!.goto(url);
    await expect(a!.getByText('今、2 人で書いています')).toBeVisible();
    await a!.getByLabel('お名前').fill('たろう');
    await a!.getByRole('button', { name: '書き込む' }).click();
    await a!.getByLabel('たろうさんの言葉').fill('あけましておめでとう');
    await expect(b!.getByLabel('たろうさんの言葉')).toHaveValue('あけましておめでとう');
    await b!.getByLabel('たろうさんの言葉').fill('あけましておめでとうございます');
    await expect(a!.getByLabel('たろうさんの言葉')).toHaveValue('あけましておめでとうございます');
    expect(await b!.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await b!.context().close();
    await expect(a!.getByText('今は、あなただけです')).toBeVisible();
    await a!.context().close();
  } finally { await room.close(); }
});
