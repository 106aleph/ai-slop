import { expect, test, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
import { Cutter, post, read } from '../web/mahjong/online/mqtt.ts';

test.use({ serviceWorkers: 'block' });

/** 公開の中継の代わり。本物には、つながない */
class Relay {
  #seats = new Map<WebSocketRoute, string[]>();
  async join(context: BrowserContext) {
    await context.routeWebSocket(/^wss:/, (socket) => {
      const cutter = new Cutter();
      this.#seats.set(socket, []);
      socket.onClose(() => this.#seats.delete(socket));
      socket.onMessage((data) => {
        for (const { kind, body } of cutter.add(new Uint8Array(data as Buffer))) {
          if (kind === 1) socket.send(Buffer.from([0x20, 2, 0, 0]));
          if (kind === 8) {
            const topics: string[] = [];
            for (let at = 2; at < body.length;) { const size = body[at]! << 8 | body[at + 1]!; topics.push(new TextDecoder().decode(body.slice(at + 2, at + 2 + size))); at += 3 + size; }
            this.#seats.set(socket, topics);
            socket.send(Buffer.from([0x90, 2 + topics.length, 0, 1, ...topics.map(() => 0)]));
          }
          if (kind === 3) { const { topic, data: inside } = read(body); for (const [other, topics] of this.#seats) if (topics.some((one) => one === topic || (one.endsWith('/+') && topic.startsWith(one.slice(0, -1))))) other.send(Buffer.from(post(topic, inside))); }
        }
      });
    });
  }
}

test('麻雀: 同じ合言葉を入れた 2 人が、同じ卓で打てる', async ({ browser }) => {
  test.setTimeout(240_000);
  const relay = new Relay();
  const open = async (width: number, height: number): Promise<Page> => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await relay.join(context);
    return context.newPage();
  };
  const [host, guest] = [await open(820, 1106), await open(390, 760)];
  await host.goto('mahjong.html');
  if (await host.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  await host.getByLabel('3 人').check();
  for (const who of ['下家', '上家']) await host.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  await host.getByRole('group', { name: 'ルール' }).getByLabel('飛び').uncheck();
  await host.getByRole('button', { name: '友だちと打つ' }).click();
  await host.getByLabel('合言葉').fill('ねぎ');
  await host.getByRole('button', { name: '卓につく' }).click();
  await expect(host.locator('#lobby'), '短い合言葉では、始まらない').toBeHidden();
  await host.getByRole('button', { name: 'おまかせ' }).click();
  await host.getByLabel('名前').fill('<b>主</b>');
  await host.getByRole('button', { name: '卓につく' }).click();
  await expect(host.getByRole('button', { name: '始める' })).toBeVisible({ timeout: 20_000 });

  // 送られてきたリンクを開けば、合言葉はもう入っている
  await guest.goto(host.url());
  await guest.getByLabel('名前').fill('たぬき');
  await guest.getByRole('button', { name: '卓につく' }).click();
  for (const page of [host, guest]) await expect(page.locator('#members li')).toHaveText([/<b>主<\/b>/, /たぬき/, 'AI'], { timeout: 20_000 });
  await expect(guest.getByRole('button', { name: '始める' })).toBeHidden();
  // ルールは、卓を動かす人のもの
  const aid = (page: Page) => page.locator('#house').getByLabel('AI の助け');
  const helpers = async (shown: boolean) => { for (const page of [host, guest]) { await expect(aid(page)).toBeChecked({ checked: shown }); for (const name of ['全自動', '助言']) await expect(page.getByRole('button', { name })).toBeVisible({ visible: shown }); } };
  for (const page of [host, guest]) { const house = page.locator('#house'); await expect(house.getByLabel('飛び')).not.toBeChecked(); await expect(house.getByLabel('赤')).toBeChecked(); }
  await helpers(false);
  // 変えられるのは、卓を動かす人だけ。変えると、ほかの人の画面にも出る
  await expect(aid(guest)).toBeDisabled();
  await aid(host).check();
  await helpers(true);
  // 入れたままでも、止められたら切れる
  await guest.getByRole('button', { name: '全自動' }).click();
  await aid(host).uncheck();
  await helpers(false);
  await expect(guest.locator('#auto')).toHaveAttribute('aria-pressed', 'false');
  for (const page of [host, guest]) { expect(await page.evaluate(() => document.querySelector('#start')!.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.getByRole('button', { name: '速く' }).click(); }
  await host.getByRole('button', { name: '始める' }).click();
  for (const page of [host, guest]) { await page.getByRole('button', { name: '鳴かない' }).click(); await expect(page.locator('#hand button').nth(12)).toBeVisible({ timeout: 30_000 }); }
  await expect(host.locator('#tags b')).toHaveText(['たぬき']);
  await expect(guest.locator('#tags b')).toHaveText(['<b>主</b>']);

  // 2 人とも、自分の番で切ると、次の番が回ってくる
  // 数えた直後に番が終わると、押せる牌がない。次の番まで待つと、相手の番を進める人がいなくなって止まるので、すぐあきらめてやり直す
  const discard = async (page: Page) => { await page.locator('#hand button:enabled').last().press('Enter', { timeout: 2000 }); };
  const turns = { host: 0, guest: 0 };
  await expect(async () => {
    if (await host.locator('#hand button:enabled').count()) { await discard(host); turns.host++; }
    if (await guest.locator('#hand button:enabled').count()) { await discard(guest); turns.guest++; }
    expect(Math.min(turns.host, turns.guest)).toBeGreaterThan(2);
  }).toPass({ timeout: 90_000, intervals: [60] });

  // 作り物の中継には、画面が閉じる瞬間に送ったものが届かない。だから、どちらも黙って消えたときの道を通る
  // 相手がいなくなると、AI が代わりに打って、対局は続く。同じ窓で戻れば、同じ席に座れる
  await guest.reload();
  await expect(host.locator('#tags .gone')).toHaveText('たぬき', { timeout: 40_000 });
  await guest.getByRole('button', { name: '卓につく' }).click();
  await expect(host.locator('#tags .gone')).toHaveCount(0, { timeout: 20_000 });
  await expect(guest.locator('#hand button').first()).toBeVisible({ timeout: 20_000 });

  // 卓を動かしている人が画面を閉じても、残った人が引き継いで、打ち続けられる
  await host.close();
  await expect(guest.locator('.again')).toBeVisible({ timeout: 60_000 });
  expect(await guest.locator('.again').evaluate((one) => { const { left, right } = one.getBoundingClientRect(); return left >= 0 && right <= innerWidth; })).toBe(true);
  await expect(guest.locator('#tags .gone')).toHaveText('<b>主</b>');
  // 読み直したので、ボタンも元に戻っている
  for (const name of ['速く', '鳴かない']) await guest.getByRole('button', { name }).click();
  let more = 0;
  await expect(async () => {
    if (await guest.locator('#go').isVisible()) await guest.locator('#go').click();
    if (await guest.locator('#hand button:enabled').count()) { await discard(guest); more++; }
    expect(more).toBeGreaterThan(3);
  }).toPass({ timeout: 60_000, intervals: [60] });

  // 閉じた人も、同じ合言葉で戻ってこられる。そのあと画面を見なくなったら、その番は AI が打つ
  const back = await host.context().newPage();
  await back.goto(guest.url());
  await back.getByLabel('名前').fill('もどり');
  await back.getByRole('button', { name: '卓につく' }).click();
  await expect(back.locator('#hand button').first()).toBeVisible({ timeout: 30_000 });
  await expect(guest.locator('#tags b', { hasText: 'もどり' })).toBeVisible({ timeout: 20_000 });
  await guest.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  // もどりの席は、AI がもう立直しているかもしれない。だから、画面を見ていない人の番を見る
  await expect(guest.locator('#hand button:enabled').first()).toBeVisible({ timeout: 60_000 });
  await expect(guest.locator('#hand button:enabled')).toHaveCount(0, { timeout: 15_000 });
  await host.context().close();
  await guest.context().close();
});
