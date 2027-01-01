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
  test.setTimeout(180_000);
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
  for (const page of [host, guest]) { expect(await page.evaluate(() => document.querySelector('#start')!.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.getByRole('button', { name: '速く' }).click(); await page.getByRole('button', { name: '鳴かない' }).click(); }
  await host.getByRole('button', { name: '始める' }).click();
  for (const page of [host, guest]) await expect(page.locator('#hand button').nth(12)).toBeVisible({ timeout: 30_000 });
  await expect(host.locator('#tags b')).toHaveText(['たぬき']);
  await expect(guest.locator('#tags b')).toHaveText(['<b>主</b>']);

  // 2 人とも、自分の番で切ると、次の番が回ってくる
  const discard = async (page: Page) => { await page.locator('#hand button:enabled').last().press('Enter'); };
  const turns = { host: 0, guest: 0 };
  await expect(async () => {
    if (await host.locator('#hand button:enabled').count()) { await discard(host); turns.host++; }
    if (await guest.locator('#hand button:enabled').count()) { await discard(guest); turns.guest++; }
    expect(Math.min(turns.host, turns.guest)).toBeGreaterThan(2);
  }).toPass({ timeout: 90_000, intervals: [60] });

  // 相手がいなくなると、AI が代わりに打って、対局は続く。同じ窓で戻れば、同じ席に座れる
  await guest.reload();
  await expect(host.locator('#tags .gone')).toHaveText('たぬき', { timeout: 40_000 });
  await guest.getByRole('button', { name: '卓につく' }).click();
  await expect(host.locator('#tags .gone')).toHaveCount(0, { timeout: 20_000 });
  await expect(guest.locator('#hand button').first()).toBeVisible({ timeout: 20_000 });
  await host.context().close();
  await guest.context().close();
});
