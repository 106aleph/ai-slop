import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './github.ts';
import { robot } from '../web/mahjong/ai.ts';
import { Game } from '../web/mahjong/game.ts';
import { pack, type Hand } from '../web/mahjong/kifu.ts';
import { STANDARD } from '../web/mahjong/rules.ts';

// GitHub の代わりを返すには、Service Worker を通さないほうが確実。オフラインは offline.spec.ts で試す
test.use({ serviceWorkers: 'block' });

const PAGES = ['', 'search.html', 'check.html', 'city.html', 'reserve.html', 'admin.html', 'game.html', 'radio.html', 'vending.html', 'handwriting.html', 'culture.html', 'stamps.html', 'language.html', 'phone.html', 'aquarium.html', 'marker.html', 'mahjong.html', 'annex.html', 'failures.html', 'licenses/'];

for (const name of PAGES) {
  test(`${name || '入口'}: 横にはみ出さず、読み上げでも使える`, async ({ page }) => {
    await page.goto(name);
    await expect(page.locator('h1').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(' / ')}`)).toEqual([]);
  });
}

test('入口から全部の階へ行って、戻ってこられる', async ({ page }) => {
  await page.goto('');
  const links = await page.locator('li a').evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
  expect(links.length).toBeGreaterThan(6);
  for (const link of links) {
    expect((await page.goto(link))?.status(), link).toBe(200);
    await page.getByRole('link', { name: '館内案内へ戻る' }).click();
    await expect(page.getByRole('heading', { name: '館内案内' })).toBeVisible();
  }
});

test('入口: やりたいことで階を絞り、おまかせでも行ける', async ({ page }) => {
  await page.goto('');
  await page.getByLabel('何をしたいですか').fill('聞く');
  await expect(page.locator('li:visible')).toHaveCount(1);
  await page.getByLabel('何をしたいですか').fill('泳ぐ');
  await expect(page.getByText('その階は、まだありません。')).toBeVisible();
  await page.getByLabel('何をしたいですか').fill('水族館');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/aquarium\.html$/);
  await page.goto('');
  await page.getByRole('button', { name: 'おまかせで、どこかの階へ' }).click();
  await expect(page).toHaveURL(/\w\.html$/);
});

test('入口から、使っている部品の許諾文を読める', async ({ page }) => {
  await page.goto('');
  await page.getByRole('link', { name: '使っている部品' }).click();
  await expect(page).toHaveURL(/licenses\/$/);
  await page.getByText('three-stdlib').click();
  await expect(page.locator('details[open] pre')).toContainText('Permission is hereby granted');
  await page.getByRole('link', { name: '館内案内へ戻る' }).click();
  await expect(page.locator('h1')).toHaveText('館内案内');
});

test('検索: 言葉を探して、その行へのリンクが出る', async ({ page }) => {
  await page.goto('search.html');
  await expect(page.getByText('件から探せます')).toBeVisible();
  await page.getByLabel('探したい言葉').fill('縦読み');
  const hit = page.getByRole('listitem').filter({ hasText: 'slop/akeome.md' }).first();
  await expect(hit.getByRole('link')).toHaveAttribute('href', /blob\/main\/slop\/akeome\.md\?plain=1#L\d+$/);
  await expect(hit.locator('mark').first()).toHaveText('縦読み');
  await expect(page).toHaveURL(/q=/);
  await page.reload();
  await expect(page.getByLabel('探したい言葉')).toHaveValue('縦読み');
  await page.getByRole('button', { name: /にしおりを挟む$/ }).first().click();
  await page.getByLabel('探したい言葉').fill('');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'しおり' })).toBeVisible();
  await page.getByRole('button', { name: /のしおりを外す$/ }).click();
  await expect(page.getByRole('heading', { name: 'しおり' })).toBeHidden();
  await page.getByLabel('探したい言葉').fill('縦読み');
  // 矢印だけで、結果まで行って戻ってこられる
  await page.getByLabel('探したい言葉').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.listing a').first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByLabel('探したい言葉')).toBeFocused();
  await page.getByLabel('探したい言葉').fill('存在しない言葉です');
  await expect(page.getByText('見つかりませんでした')).toBeVisible();
});

test('検索: GitHub に断られたら、そう言う', async ({ page }) => {
  await page.route('https://api.github.com/**', (route) => route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('search.html');
  await expect(page.getByText('GitHub に聞きすぎました')).toBeVisible();
  await expect(page.getByRole('button', { name: 'もう一度読む' })).toBeVisible();
});

test('診断: 健康な文章と、スロップを見分ける', async ({ page }) => {
  await page.goto('check.html');
  await page.getByLabel('検体').fill('今日は雨でした。傘を持って出かけました。');
  await expect(page.getByText('異常なし')).toBeVisible();
  await page.getByRole('button', { name: 'Muse' }).click();
  await expect(page.getByText('スロップです', { exact: true })).toBeVisible();
  await expect(page.locator('.text mark').first()).toBeVisible();
  await page.getByLabel('ファイルを開く').setInputFiles({ name: 'memo.md', mimeType: 'text/markdown', buffer: Buffer.from('後日検討します。') });
  await expect(page.getByLabel('検体', { exact: true })).toHaveValue('後日検討します。');
  await page.getByLabel('ファイルを開く').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0, 0xff]) });
  await expect(page.getByText('photo.png は、文章として読めませんでした')).toBeVisible();
  await page.getByLabel('検体').fill('たぶん、念のため雨です。革新的です。');
  await page.getByRole('button', { name: '消せるスロップを消す（2 か所）' }).click();
  await expect(page.getByLabel('検体')).toHaveValue('雨です。革新的です。');
  await expect(page.getByRole('button', { name: '消せるスロップを消す' })).toBeDisabled();
  const sheet = page.waitForEvent('download');
  await page.getByRole('button', { name: '診断書を保存' }).click();
  expect((await sheet).suggestedFilename()).toBe('slop-certificate.md');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.getByLabel('検体')).toHaveValue('たぶん、念のため雨です。革新的です。');
  await page.getByRole('button', { name: '捨てる' }).click();
  await expect(page.getByText('検体をお待ちしています')).toBeVisible();
});

test('街: 建物を選ぶと、名前と大きさが出る', async ({ page }) => {
  await page.goto('city.html');
  await expect(page.locator('canvas').or(page.getByText('3D を描けません')).first()).toBeVisible();
  await page.locator('.tallest button').first().click();
  await expect(page.locator('.card h2')).toHaveText(/\S/);
  await expect(page.locator('.card').getByRole('link')).toHaveAttribute('href', /blob\/main\/./);
  const night = page.getByRole('button', { name: '夜にする' });
  if (await night.isVisible()) { await night.click(); await expect(night).toHaveAttribute('aria-pressed', 'true'); }
  await page.getByLabel('名前で探す').fill('readme slopgit');
  await page.getByRole('button', { name: 'projects/slopgit/README.md' }).click();
  await expect(page.locator('.card h2')).toHaveText('projects/slopgit/README.md');
  await page.reload();
  await expect(page.locator('.card h2')).toHaveText('projects/slopgit/README.md');
  await page.getByLabel('名前で探す').fill('ない建物');
  await expect(page.getByText('その名前の建物は、ありません。')).toBeVisible();
  await page.getByRole('button', { name: /^Rust/ }).click();
  await expect(page.getByRole('button', { name: /^Rust/ })).toHaveAttribute('aria-pressed', 'true');
});

test('ゲーム: 落とすと積もって、点が入る', async ({ page }) => {
  await page.goto('game.html');
  const box = (await page.locator('#box').boundingBox())!;
  await expect(async () => {
    await page.mouse.click(box.x + box.width / 2, box.y + 30);
    expect(Number(await page.locator('#score').innerText())).toBeGreaterThan(0);
  }).toPass({ intervals: [600], timeout: 20_000 });
  await page.getByRole('button', { name: '箱を揺らす（あと 3 回）' }).click();
  await expect(page.getByRole('button', { name: '箱を揺らす（あと 2 回）' })).toBeVisible();
  await page.getByRole('button', { name: '休む' }).click();
  await expect(page.locator('#news')).toHaveText('休んでいます');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: '続ける' }).click();
  await expect(page.getByRole('button', { name: '休む' })).toHaveAttribute('aria-pressed', 'false');
  const order = async () => { await page.getByRole('button', { name: '今日の箱' }).click(); const name = await page.locator('#next').getAttribute('aria-label'); await page.getByRole('button', { name: '今日の箱' }).click(); return name; };
  expect(await order()).toBe(await order());
});

test('放送局: 流すと、本当に音が出て、次のコミットへ進む', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', '音を出す装置がない CI でも音を作れるのは、Chromium だけ');
  await page.addInitScript(() => {
    // スピーカーの直前で、音の大きさを測る
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...to: unknown[]) => AudioNode;
    Object.assign(window, { peak: 0 });
    AudioNode.prototype.connect = function (this: AudioNode, ...to: unknown[]) {
      if (to[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        const wave = new Float32Array(meter.fftSize);
        setInterval(() => { meter.getFloatTimeDomainData(wave); Object.assign(window, { peak: Math.max((window as unknown as { peak: number }).peak, ...wave) }); }, 50);
      }
      return connect.apply(this, to);
    } as typeof AudioNode.prototype.connect;
  });
  await page.goto('radio.html');
  await expect(page.locator('#count')).toHaveText('1 / 3 番目のコミット');
  const midi = page.waitForEvent('download');
  await page.getByRole('button', { name: /MIDI にする$/ }).click();
  expect((await midi).suggestedFilename()).toBe('slop-radio.mid');
  await page.goto('radio.html#' + '4'.repeat(10));
  await page.reload();
  await expect(page.locator('#count')).toHaveText('2 / 3 番目のコミット');
  await page.goto('radio.html#');
  await page.reload();
  // 修正を外すと、機能の次は文書になる
  await page.getByRole('button', { name: /^直したもの/ }).click();
  await page.getByRole('button', { name: '次へ' }).click();
  await expect(page.locator('#count')).toHaveText('3 / 3 番目のコミット');
  await page.getByRole('button', { name: '前へ' }).click();
  await expect(page.locator('#count')).toHaveText('1 / 3 番目のコミット');
  await page.getByRole('button', { name: /^直したもの/ }).click();
  await page.getByRole('button', { name: '流す' }).click();
  await expect(page.locator('#count')).toHaveText('2 / 3 番目のコミット');
  expect(await page.evaluate(() => (window as unknown as { peak: number }).peak)).toBeGreaterThan(0.02);
  await page.getByRole('button', { name: '次へ' }).click();
  await expect(page.getByText('本日の放送を終わります')).toBeVisible();
  await expect(page.getByRole('button', { name: '流す' })).toBeVisible();
});

test('自販機: 買うと缶が出て、スロップが読めて、お釣りが返る', async ({ page }) => {
  await page.goto('vending.html');
  await page.getByRole('button', { name: '慎重な緑茶' }).click();
  await expect(page.getByText('あと 130 円です')).toBeVisible();
  await page.getByRole('button', { name: '500 円を入れる' }).click();
  await page.getByRole('button', { name: '慎重な緑茶' }).click();
  await page.getByRole('button', { name: '慎重な緑茶を取り出す' }).click();
  const can = page.locator('section').filter({ hasText: '原材料: slop/claude.md' });
  await expect(can).toBeVisible();
  await expect(can).not.toContainText('読んでいます');
  await expect(can).not.toContainText('読めません');
  await expect(page.getByRole('heading', { name: '飲み終わった缶の棚 1 / 8 種類' })).toBeVisible();
  await page.getByRole('button', { name: 'お金を返す' }).click();
  await expect(page.getByRole('heading', { name: /お財布/ })).toContainText('1,370 円');
  await page.getByRole('button', { name: 'レシートを出す' }).click();
  await expect(page.getByRole('region', { name: 'レシート' })).toContainText(/合計 1 本 +130円/);
  await page.reload();
  await expect(page.getByText('慎重な緑茶 1 本')).toBeVisible();
});

test('筆跡鑑定: 学習が終わって、最後まで勝負できる', async ({ page }) => {
  await page.goto('handwriting.html');
  for (let i = 1; i <= 10; i++) {
    await expect(page.getByText(`${i} 問目 / 10`)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('group', { name: '書いた AI' }).getByRole('button').nth(i % 5).click();
    await expect(page.locator('.verdict')).toContainText('モデルは');
    if (i === 1) await expect(page.locator('.verdict')).toContainText('モデルの決め手: 「');
    await page.getByRole('button', { name: i === 10 ? '結果を見る' : '次の文' }).click();
  }
  await expect(page.getByRole('heading', { name: /勝ちです|引き分けです/ })).toBeVisible();
  const right = Number(await page.locator('.total b').first().innerText());
  await expect(page.locator('.missed li')).toHaveCount(10 - right);
  await page.getByLabel('あなたの文は').fill('念のため、確認しておきました。');
  await expect(page.locator('.mine .bars li')).toHaveCount(5);
});

test('培養: 植えると広がり、ふき取ると消える', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('culture.html');
  const spread = async () => Number.parseFloat(await page.locator('#grown').innerText());
  await expect(page.getByText('マスを育てています')).toBeVisible();
  await expect.poll(spread, { timeout: 20_000 }).toBeGreaterThan(1);
  const photo = page.waitForEvent('download');
  await page.getByRole('button', { name: '写真を保存' }).click();
  expect((await photo).suggestedFilename()).toBe('slop-agate.png');
  await page.getByText('自分で混ぜる').click();
  await page.getByLabel('広がる速さ').fill('0');
  await page.getByLabel('帯の細かさ').fill('0.2');
  await expect(page.getByRole('button', { name: 'めのう' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: '水紋' }).click();
  await expect(page.getByLabel('広がる速さ')).toHaveValue('3');
  await page.getByRole('button', { name: '皿を替える' }).click();
  await page.getByRole('button', { name: '全部ふき取る' }).click();
  await expect.poll(spread, { timeout: 20_000 }).toBe(0);
  await page.getByLabel('字の形に植える').fill('一');
  await page.getByRole('button', { name: '植える' }).last().click();
  await expect.poll(spread, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: '育てる' }).click();
  await page.getByRole('button', { name: '全部ふき取る' }).click();
  await expect.poll(spread, { timeout: 20_000 }).toBe(0);
  // スマホの幅では、ボタンを押しに行った間に、皿が画面の外へ出ている
  await page.locator('#dish').scrollIntoViewIfNeeded();
  const box = (await page.locator('#dish').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(spread, { timeout: 20_000 }).toBeGreaterThan(0);
});

test('スタンプラリー: 触った階にだけ、印が押される', async ({ page }) => {
  await page.goto('reserve.html');
  await page.getByRole('link', { name: '館内案内へ戻る' }).click();
  await page.goto('stamps.html');
  await expect(page.getByText('まだ 1 つも押していません')).toBeVisible();
  await page.goto('reserve.html');
  await page.getByLabel('お名前').click();
  // 印を書き終わる前にページを離れると、残らない
  await page.waitForTimeout(600);
  await page.goto('game.html');
  await page.locator('#box').click();
  await page.waitForTimeout(600);
  await expect(async () => {
    await page.goto('stamps.html');
    await expect(page.getByText('回りはじめました')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('link', { name: /動作確認の予約、押しました/ })).toBeVisible();
  // 入口にも、同じ印が出る
  await page.goto('');
  await expect(page.locator('li em')).toHaveCount(2);
  await page.goto('stamps.html');
  await expect(page.getByRole('link', { name: /スロップ落とし、押しました/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /スロップ検索、まだです/ })).toBeVisible();
  await page.getByRole('button', { name: 'まだの階へ、適当に行く' }).click();
  await expect(page).not.toHaveURL(/stamps|reserve|game/);
  await page.goto('stamps.html');
  await page.getByRole('button', { name: '新しい台紙にする' }).click();
  await page.getByRole('button', { name: '消す', exact: true }).click();
  await expect(page.getByText('まだ 1 つも押していません')).toBeVisible();
});

test('スロップ語: 書いて、動かして、間違いを教わって、リンクで渡せる', async ({ page }) => {
  await page.goto('language.html');
  const code = page.getByLabel('スロップ語のプログラム');
  const said = page.locator('#said li');
  const run = page.getByRole('button', { name: '動かす' });
  await page.getByRole('button', { name: 'FizzBuzz' }).click();
  await expect(page.locator('#status')).toContainText('手で終わりました');
  await expect(said.nth(14)).toHaveText('FizzBuzz');
  await code.fill('名前は「お名前は？」と聞いた返事。「はい、」と名前と言う。');
  await run.click();
  await page.getByLabel('お名前は？').fill('スロップ');
  await page.getByRole('button', { name: '答える' }).click();
  await expect(said.last()).toHaveText('はい、スロップ');
  await expect(page.getByLabel('お名前は？')).toBeHidden();
  await page.getByRole('button', { name: 'ゆっくり' }).click();
  await code.fill('「一」と言う。\n「二」と言う。');
  await run.click();
  await expect(page.locator('.cm-now')).toHaveText('「一」と言う。');
  await expect(page.locator('.cm-now')).toHaveText('「二」と言う。');
  await expect(page.locator('#status')).toContainText('2 手で終わりました');
  await expect(page.locator('.cm-now')).toHaveCount(0);
  await page.getByRole('button', { name: 'ゆっくり' }).click();
  await code.fill('卵は3\n卵と言う。');
  await run.click();
  await expect(said).toHaveText(['1 行目: 文の終わりの「。」を忘れています']);
  await code.fill('ずっと { 「あ」と言う。 }');
  await run.click();
  await expect(said.nth(3)).toBeVisible();
  await page.getByRole('button', { name: '止める' }).click();
  await expect(page.locator('#status')).toHaveText('止めました。');
  await code.fill('「渡した」と言う。');
  await page.getByRole('button', { name: 'リンクをコピー' }).click();
  await expect(page).toHaveURL(/#.+/);
  await page.reload();
  await run.click();
  await expect(said).toHaveText(['渡した']);
});

test('糸電話: 2 つの窓をつないで、話して、切れる', async ({ page, context, browserName }) => {
  // テスト用の Firefox は自分の住所を出さず、Linux の WebKit は .local の住所を引けないので、CI の中ではつながらない
  test.skip(browserName !== 'chromium', 'つなぐところは Chromium だけで試す');
  await page.goto('phone.html');
  const other = await context.newPage();
  // コピーしたものを読む許可は、ブラウザーごとに違う。書き込む先を差し替えて受け取る
  for (const one of [page, other]) await one.addInitScript(() => { navigator.clipboard.writeText = async (text) => { document.documentElement.dataset.copied = text; }; });
  const copied = async (one: typeof page) => {
    await one.getByRole('button', { name: 'リンクをコピー' }).click();
    await expect(one.locator('html')).toHaveAttribute('data-copied', /#/);
    return (await one.locator('html').getAttribute('data-copied'))!;
  };
  await page.reload();
  await page.getByRole('button', { name: '糸を垂らす' }).click();
  await expect(page.getByRole('img', { name: 'つなぐための QR コード' })).toBeVisible();
  await other.goto(await copied(page));
  const answer = await copied(other);
  await page.getByLabel('リンクをもらったなら').fill('変な言葉');
  await page.getByRole('button', { name: 'つなぐ' }).click();
  await expect(page.locator('#status')).toHaveText('糸電話の符丁ではありません。');
  await page.getByLabel('リンクをもらったなら').fill(answer);
  await page.getByRole('button', { name: 'つなぐ' }).click();
  for (const one of [page, other]) await expect(one.locator('#status')).toHaveText('つながりました。', { timeout: 15_000 });
  await page.getByLabel('糸に向かって言う').fill('<b>もしもし</b>');
  await page.getByRole('button', { name: '言う' }).click();
  await expect(other.locator('#said')).toHaveText('<b>もしもし</b>');
  await page.getByRole('button', { name: '絵を描く' }).click();
  const pad = (await page.locator('#pad').boundingBox())!;
  await page.mouse.move(pad.x + 20, pad.y + 20);
  await page.mouse.down();
  await page.mouse.move(pad.x + 120, pad.y + 90, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'この絵を送る' }).click();
  await expect(other.getByRole('img', { name: '相手が描いた絵' }).locator('path')).toHaveAttribute('d', /^M\d+ \d+( \d+){4,}$/);
  const talk = page.waitForEvent('download');
  await page.getByRole('button', { name: '話したことを保存' }).click();
  expect(readFileSync((await (await talk).path())!, 'utf8')).toBe('自分: <b>もしもし</b>\n自分: （絵）\n');
  await other.getByRole('button', { name: '糸を引く' }).click();
  await expect(page.locator('#status')).toHaveText('相手が糸を引きました。');
  // 両方が同時に話し始めても、もつれない
  await Promise.all([page, other].map((one) => one.getByRole('button', { name: '声で話す' }).click()));
  for (const one of [page, other]) await expect.poll(() => one.locator('#ear').evaluate((ear: HTMLAudioElement) => ear.currentTime)).toBeGreaterThan(0.5);
  await page.getByRole('button', { name: '声を止める' }).click();
  await expect(other.locator('#status')).toHaveText('相手が声で話すのをやめました。');
  await other.getByRole('button', { name: '糸を切る' }).click();
  await expect(page.locator('#status')).toHaveText('糸が切れました。');
});

test('水族館: 魚を呼ぶとコミットがわかり、エサを食べ、たたくと逃げる', async ({ page }) => {
  // CI には絵を描く専用の部品がないので、小さい画面で、ゆっくり待つ
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 480, height: 640 });
  await page.goto('aquarium.html');
  const status = page.locator('#status');
  await expect(status).toHaveText('3 匹います。');
  await page.getByRole('button', { name: '1 匹呼ぶ' }).click();
  await expect(page.locator('#title')).toHaveText(/^(docs: 説明を書く|fix: 直す|feat: 作る)$/);
  await expect(page.getByRole('link', { name: 'コミットを見る' })).toHaveAttribute('href', /\/commit\/[345]{40}$/);
  const photo = page.waitForEvent('download');
  await page.getByRole('button', { name: '写真を撮る' }).click();
  expect((await photo).suggestedFilename()).toBe('slop-aquarium.png');
  await page.getByRole('button', { name: '修正 は フグ' }).click();
  await expect(status).toHaveText('フグは 1 匹います。');
  await page.getByRole('button', { name: '修正 は フグ' }).click();
  await expect(status).toHaveText('みんな見えるようにしました。');
  await page.getByLabel('言葉で探す').fill('直す');
  await page.getByRole('button', { name: '探す', exact: true }).click();
  await expect(page.locator('#title')).toHaveText('fix: 直す');
  await expect(status).toHaveText('「直す」の魚が 1 匹います。');
  await page.getByLabel('言葉で探す').fill('クジラ');
  await page.getByRole('button', { name: '探す', exact: true }).click();
  await expect(status).toHaveText('「クジラ」の魚は、いません。');
  await page.getByRole('button', { name: 'ガラスをたたく' }).click();
  await expect(status).toHaveText(/逃げました|気にしていません/);
  await page.getByRole('button', { name: '水を替える' }).click();
  await expect(status).toHaveText('もともときれいでした。');
  await expect(async () => {
    await page.getByRole('button', { name: 'エサをまく' }).click();
    await expect(status).toHaveText(/エサを \d+ 粒食べました。/, { timeout: 15_000 });
  }).toPass();
});

test('蛍光ペン: 線を引いて、消して、元に戻せる', async ({ page }) => {
  await page.goto('marker.html');
  const status = page.locator('#status');
  const last = page.locator('#paper p').last();
  await page.getByRole('button', { name: '線を引く' }).click();
  await expect(status).toHaveText('16 か所に引きました。スロップ度は 67 です。');
  const hedge = page.getByRole('button', { name: '逃げ', exact: true });
  await hedge.click();
  await expect(status).not.toContainText('16 か所');
  await expect(status).toContainText('か所に引きました');
  await hedge.click();
  await expect(status).toContainText('16 か所に引きました');
  await page.getByRole('button', { name: '次のところへ' }).click();
  await page.getByRole('button', { name: '次のところへ' }).click();
  await expect(status).toHaveText('16 か所のうちの 2 か所目です。');
  expect(await page.evaluate(() => [...CSS.highlights.get('slop-now')!].map(String))).toEqual(['スロップ']);
  await page.getByRole('button', { name: '消せるものを消す' }).click();
  await expect(last).toHaveText('包括的なソリューションが実現できた。');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(last).toHaveText('まとめると、包括的なソリューションが実現できたと言えるでしょう。');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'slop-marker.zip' }).click()]);
  expect(download.suggestedFilename()).toBe('slop-marker.zip');
});

/** 決まった山で始めて、want が出るまで、いちばん右の牌を切り続ける */
const deal = async (page: Page, seed: number, want: Locator, quiet: boolean) => {
  await page.goto('about:blank');
  await page.goto(`mahjong.html#${seed}`);
  await page.getByRole('button', { name: '速く' }).click();
  for (const who of ['下家', '対面', '上家']) await page.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  await page.getByRole('button', { name: '打つ', exact: true }).click();
  if (quiet) await page.getByRole('button', { name: '鳴かない' }).click();
  await expect(async () => {
    // できることが出ていないのを確かめてから切るまでを、1 度にする。あいだに出ると、押しのがす
    await page.evaluate(() => { if (!document.querySelector('#actions button')) [...document.querySelectorAll<HTMLButtonElement>('#hand button:enabled')].at(-1)?.click(); });
    await expect(want).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 90_000, intervals: [30] });
};

test('麻雀: 鳴けて、立直できる', async ({ page }) => {
  test.setTimeout(240_000);
  // 絵を描く手間を減らして、牌の動きを待たない
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  const hand = page.locator('#hand button');
  await page.evaluate(() => localStorage.setItem('slop-mahjong-record', '[{"place":2,"score":28000,"winds":1}]'));
  await page.reload();
  await expect(page.locator('#record')).toContainText('1 戦　平均 2.00 位');
  // 前の形の成績も、開けば見られる。くわしい数は、まだない
  await page.locator('#record summary').click();
  await expect(page.locator('#places')).toContainText('100.0%');
  await expect(page.locator('#facts')).toHaveText('最高28,000');
  await page.getByRole('button', { name: '消す' }).click();
  await page.getByRole('button', { name: '本当に?' }).click();
  await expect(page.locator('#record')).toBeHidden();
  const pon = page.getByRole('button', { name: /^ポン/ });
  await deal(page, 2, pon, false);
  await pon.click();
  await expect(hand).toHaveCount(11);

  const riichi = page.getByRole('button', { name: '立直' });
  await deal(page, 102, riichi, true);
  await page.getByRole('button', { name: '助言' }).click();
  await expect(page.locator('#note')).toHaveText(/^助言: .+/);
  await page.getByRole('button', { name: '助言' }).click();
  // 手引き。入れたときだけ、左下に役の一覧の入口が出る
  const guide = page.getByRole('button', { name: '手引き' });
  const book = page.getByRole('dialog', { name: '役の一覧' });
  await guide.click();
  await page.getByRole('button', { name: '役の一覧' }).click();
  await expect(book).toContainText('国士無双');
  expect(await book.evaluate((sheet) => sheet.scrollWidth - sheet.clientWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(book).toBeHidden();
  await guide.click();
  await expect(page.getByRole('button', { name: '役の一覧' })).toHaveCount(0);
  await riichi.click();
  expect(await page.locator('#hand button:enabled').count()).toBeLessThan(14);
  await page.locator('#hand button:enabled').first().press('Enter');
  await expect(page.locator('#note')).toContainText('待ち');
  await expect(page.locator('#hand button:enabled')).toHaveCount(0);
});

test('麻雀: 途中で閉じても、同じところから続きを打てる', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html#7');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  // 読めない記録は、ないのと同じ
  await page.evaluate(() => localStorage.setItem('slop-18', '{"v":99}'));
  await page.reload();
  const resume = page.getByRole('button', { name: /^続きから/ });
  await expect(resume).toBeHidden();
  for (const who of ['下家', '対面', '上家']) await page.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  const lucky = page.locator('input[name=rules][value=lucky]');
  await lucky.uncheck();
  await page.getByRole('button', { name: '速く' }).click();
  await page.getByRole('button', { name: '打つ', exact: true }).click();
  await page.getByRole('button', { name: '鳴かない' }).click();
  const mine = page.locator('#hand button:enabled');
  const tiles = () => page.locator('#hand button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
  const left = () => page.evaluate(() => JSON.parse(localStorage.getItem('slop-18')!).hands.at(-1).acts.split(' ').length);
  for (let i = 0; i < 3; i++) { await expect(mine).toHaveCount(14, { timeout: 30_000 }); const before = await left(); await mine.last().press('Enter'); await expect.poll(left).toBeGreaterThan(before); }
  await expect(mine).toHaveCount(14, { timeout: 30_000 });
  const [hand, acts] = [await tiles(), await left()];
  await page.getByRole('button', { name: '中断' }).click();
  await expect(resume).toContainText('東1局');
  await lucky.check();
  await resume.click();
  await expect(lucky, 'ルールも、打ちかけの対局に戻る').not.toBeChecked();
  await expect(mine).toHaveCount(14, { timeout: 30_000 });
  expect(await tiles()).toEqual(hand);
  await mine.last().press('Enter');
  await expect.poll(left).toBeGreaterThan(acts);
});

test('麻雀: 起家は抽選で決まり、続きから打っても変わらない', async ({ page }) => {
  test.setTimeout(120_000);
  // くじは、いつも最後の 1 本を引く。自分の上家が起家になる
  await page.addInitScript(() => { Math.random = () => 0.99; });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  for (const who of ['下家', '対面', '上家']) await page.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  await page.getByRole('button', { name: '速く' }).click();
  await page.getByRole('button', { name: '打つ', exact: true }).click();
  const spin = () => page.evaluate(() => JSON.parse(localStorage.getItem('slop-18') ?? '{}').spin);
  await expect.poll(spin, { timeout: 30_000 }).toBe(3);
  await page.getByRole('button', { name: '中断' }).click();
  await page.getByRole('button', { name: /^続きから/ }).click();
  await expect(page.locator('#hand button').nth(12)).toBeVisible({ timeout: 30_000 });
  expect(await spin()).toBe(3);
});

test('麻雀: 終わった対局を、牌譜で 1 手ずつ見返せる', async ({ page }) => {
  // 1 対局を、先に打っておく
  const hands: Hand[] = [];
  const game: Game = new Game([robot, robot, robot, robot], (event) => { if (event.type === 'result') hands.push({ ...game.tape!, deltas: event.result.deltas }); });
  await game.play();
  const match = pack({ id: 'a', at: 0, seats: 4, winds: 1, rules: STANDARD, spin: 0, who: Array(4).fill('robot'), helped: false, auto: false, hands, next: { ...game.mark!, scores: game.scores } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  const list = page.getByRole('button', { name: '牌譜', exact: true });
  await expect(list).toBeHidden();
  // 読めないものは、出さない
  await page.evaluate((all) => localStorage.setItem('slop-19', all), JSON.stringify([{ v: 99 }, match]));
  await page.reload();
  await list.click();
  await expect(page.locator('#shelf-list button')).toHaveCount(1);
  await page.locator('#shelf-list button').filter({ hasText: game.scores[0]!.toLocaleString('ja-JP') }).click();
  // 局の一覧から選ぶ
  await expect(page.locator('#shelf-list button')).toHaveCount(hands.length);
  await page.locator('#shelf-list button').first().click();
  const next = page.getByRole('button', { name: '1 手進む' });
  const tiles = () => page.locator('#hand button').count();
  await expect.poll(tiles).toBe(13);
  // 自分が起家なので、次は自分のツモ
  await next.click();
  await expect.poll(tiles).toBe(14);
  await page.getByRole('button', { name: '全員の手を開ける' }).click();
  // 名札を押すと、その席から見る。自分の名札を押すと戻る
  await page.locator('#tags').getByRole('button', { name: '対面' }).click();
  await page.locator('#tags').getByRole('button', { name: 'あなた' }).click();
  await expect(page.locator('#tags')).not.toContainText('あなた');
  // 卓を押しても 1 手進む。次の番へ進むと、ほかの人の手を飛ばして、また 14 枚になる
  await page.locator('#table').click({ position: { x: 250, y: 200 } });
  await expect(page.locator('#reel-bar')).toHaveValue('2');
  await page.getByRole('button', { name: '次の番へ' }).click();
  await expect.poll(async () => Number(await page.locator('#reel-bar').inputValue())).toBeGreaterThan(3);
  // 押したままなら、続けて進む
  const at = Number(await page.locator('#reel-bar').inputValue());
  await next.hover();
  await page.mouse.down();
  await expect.poll(async () => Number(await page.locator('#reel-bar').inputValue())).toBeGreaterThan(at + 2);
  await page.mouse.up();
  // Miai を読めなくても、牌譜はそのまま見られる
  await page.context().route('https://raw.githubusercontent.com/**', (route) => route.abort());
  const study = page.getByRole('button', { name: 'Miai の検討' });
  await study.click();
  await expect(page.locator('#reel-trouble')).toHaveText('Miai を読めません');
  await expect(study).toHaveAttribute('aria-pressed', 'false');
  // 局の終わりまで動かすと結果が出て、その先は次の局
  await page.locator('#reel-bar').press('End');
  await expect(page.locator('#reel-tale')).not.toBeEmpty();
  await next.click();
  await expect(page.locator('#reel-bar')).toHaveValue('0');
  // 局から局へは、1 回で移れる
  const round = page.getByRole('button', { name: '局を選ぶ' });
  const second = await round.innerText();
  await page.getByRole('button', { name: '前の局' }).click();
  await expect(round).toContainText('東1局');
  await expect(page.getByRole('button', { name: '前の局' })).toBeDisabled();
  await page.getByRole('button', { name: '次の局' }).click();
  await expect.poll(() => round.innerText()).toBe(second);
  // 疑問手は、全部の局から集めて、押すとその手へ飛ぶ。本物の代わりに、いつも引いた牌を切ると答える Miai を置く
  await page.context().route('**/miai/worker.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `onmessage = ({ data: { id, kind, seat, event } }) => postMessage({ id, done: kind === 'weigh' && event.type === 'tsumo' && event.actor === seat ? [{ mjai: { type: 'dahai', pai: event.pai }, prob: 1 }] : null });` }));
  await study.click();
  await expect(page.locator('#reel-doubts progress')).toHaveJSProperty('value', 1);
  await page.getByRole('button', { name: '疑問手の一覧' }).click();
  const doubt = page.locator('#reel-doubts button').last();
  const where = (await doubt.locator('b').innerText()).trim();
  await doubt.click();
  await expect(page.locator('#reel-doubts')).toBeHidden();
  await expect(round).toContainText(where);
  await expect(page.locator('#reel-advice .off')).toHaveCount(1);
  await expect.poll(tiles).toBeGreaterThan(1);
  // Miai の知らないルールで打った牌譜では、検討を出さない
  await page.evaluate((all) => localStorage.setItem('slop-19', all), JSON.stringify([{ ...match, rules: { ...STANDARD, tanyao: false } }]));
  const back = page.getByRole('button', { name: '戻る', exact: true });
  await page.getByRole('button', { name: '局を選ぶ' }).click();
  await back.click();
  await page.locator('#shelf-list button').click();
  await page.locator('#shelf-list button').nth(1).click();
  await expect(page.getByRole('button', { name: '1 手進む' })).toBeVisible();
  await expect(study).toBeHidden();
  await page.getByRole('button', { name: '局を選ぶ' }).click();
  await back.click();
  await back.click();
  await expect(page.getByRole('button', { name: '打つ', exact: true })).toBeVisible();
});

test('麻雀: 点を数えて、次の局へ進み、全自動にもできる', async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  const hand = page.locator('#hand button');
  const next = page.getByRole('button', { name: '次へ' });
  await deal(page, 13, next, true);
  // iPad の縦と横で、結果も上の帯も、画面からはみ出さない
  for (const [width, height] of [[1180, 746], [1024, 690], [820, 1106], [744, 1059]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => { const sheet = document.querySelector('#result')!; return [sheet.scrollHeight - sheet.clientHeight, Math.max(0, document.querySelector('#sound')!.getBoundingClientRect().right - innerWidth)]; }), { message: `${width}×${height}` }).toEqual([0, 0]);
  }
  await page.setViewportSize({ width: 420, height: 560 });
  await expect(page.locator('.yaku li').first()).toContainText('翻');
  // 牌は、手牌もドラも、卓の牌と同じ厚みのあるもの
  expect(await page.locator('#result .tile.solid').count()).toBeGreaterThan(14);
  await expect(page.locator('#result .tile:not(.solid)')).toHaveCount(0);
  // 板を閉じると、卓の上で、全員の点が動く。終わると消えて、次の局へ進む
  await next.click();
  await expect(page.locator('#moves .score')).toHaveCount(4);
  const points = await page.locator('#moves .score').allTextContents();
  expect(points.reduce((sum, text) => sum + Number(text.replace(/,/g, '')), 0) % 1000).toBe(0);
  await expect(page.locator('#moves')).toBeHidden({ timeout: 20_000 });
  await expect(hand.first()).toBeVisible({ timeout: 20_000 });

  // 演出は、切ると消えて、そのまま打てる
  await expect(page.locator('#fever')).toBeVisible();
  await page.getByRole('button', { name: '演出' }).click();
  await expect(page.locator('#fever')).toBeHidden();

  // ツモ切りを入れると、触らなくても流局まで進む。次の局には持ち越さない
  const toss = page.getByRole('button', { name: 'ツモ切り' });
  await toss.click();
  await expect(next).toBeVisible({ timeout: 90_000 });
  await next.click();
  await expect(toss).toHaveAttribute('aria-pressed', 'false', { timeout: 20_000 });

  // 途中から全自動にすると、自分の番でも止まらず、結果も勝手に進む
  const auto = page.getByRole('button', { name: '全自動' });
  await auto.click();
  await expect(next).toBeVisible({ timeout: 90_000 });
  await expect(next).toBeHidden({ timeout: 10_000 });
  await auto.click();
  await expect(page.locator('#hand button:enabled').first()).toBeVisible({ timeout: 90_000 });
});

test('麻雀: 役満の名前を付けて開くと、その演出が見られて、飛ばせば打てる', async ({ page }) => {
  test.setTimeout(180_000);
  // 画面に書いた字を、全部とっておく
  await page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    const write = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...rest) { if (!said.includes(rest[0])) said.push(rest[0]); write.apply(this, rest); };
  });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  await page.goto(`mahjong.html#${encodeURIComponent('国士無双')}`);
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  // 「速く」は押さない。役の名前が出ているのが 0.5 秒だけになり、絵が遅い CI では、1 コマも描かれないことがある
  for (const who of ['下家', '対面', '上家']) await page.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  await page.getByRole('button', { name: '打つ', exact: true }).click();
  // 演出のあいだだけ、押すと飛ばせる
  await expect(page.locator('#fever')).toHaveCSS('cursor', 'pointer');
  await expect(page.locator('#hand button')).toHaveCount(0);
  // 点数を出す前は、光と音だけ。役満は、3D の演出の中で、初めて役の名前を書く
  await expect.poll(said, { timeout: 60_000 }).toContain('SKIP ▶▶');
  expect((await said()).filter((text) => /確定|満|士/.test(text))).toEqual([]);
  await expect.poll(said, { timeout: 60_000 }).toContain('国士無双');
  // 名前が出てから、次に進むまでは 2 秒ほど。描くのが遅いと、押す前に終わって、押すところがなくなるので、キーで飛ばす
  await page.keyboard.press('Escape');
  await expect(page.locator('#hand button').first()).toBeVisible({ timeout: 60_000 });
});

test('麻雀: AI に任せると、押さなくても局が終わる', async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html#5');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  await page.getByRole('button', { name: '速く' }).click();
  // 相手は、1 人ずつ別々に選べる
  const rival = (who: string, name: string) => page.getByRole('group', { name: who }).getByLabel(name);
  await rival('下家', '逃げ').check();
  await rival('上家', 'トップ').check();
  await rival('対面', '軽い AI').check();
  await expect(rival('下家', '逃げ')).toBeChecked();
  await expect(rival('対面', '軽い AI')).toBeChecked();
  // Miai の知らないルールにすると、軽い AI に替わる。戻すと、選んでいたものに戻る
  await page.getByRole('group', { name: 'ルール' }).getByLabel('喰いタン').uncheck();
  for (const who of ['下家', '上家', '自分']) { await expect(rival(who, '軽い AI')).toBeChecked(); await expect(rival(who, 'トップ')).toBeDisabled(); }
  await page.getByRole('group', { name: 'ルール' }).getByLabel('喰いタン').check();
  await expect(rival('下家', '逃げ')).toBeChecked();
  await expect(rival('対面', '軽い AI')).toBeChecked();
  // 自分の席の AI は、選ぶまでは相手に合わせる。選んだら、そのまま
  await expect(rival('自分', 'バランス')).toBeChecked();
  for (const who of ['下家', '上家']) await rival(who, '軽い AI').check();
  await expect(rival('自分', '軽い AI')).toBeChecked();
  await rival('自分', 'トップ').check();
  await rival('下家', '逃げ').check();
  await expect(rival('自分', 'トップ')).toBeChecked();
  // 重みを読めないときは、軽い AI が代わりに打つ
  await page.route('https://raw.githubusercontent.com/**', (route) => route.abort());
  await page.context().route('https://raw.githubusercontent.com/**', (route) => route.abort());
  await page.getByRole('button', { name: '観る' }).click();
  await expect(page.getByRole('button', { name: '全自動' })).toHaveAttribute('aria-pressed', 'true');
  // あがりなら卓の上に、流局なら板に、全員の点が並ぶ
  await expect(page.locator('#moves > div, #points tr')).toHaveCount(4, { timeout: 150_000 });
});

test('麻雀: 3 人を選ぶと、相手が 2 人になって、北を抜いて、最後まで打てる', async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 560 });
  await page.goto('mahjong.html#7');
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  await page.evaluate(() => localStorage.setItem('slop-mahjong-record', '[{"place":2,"score":28000,"winds":1},{"place":1,"score":51000,"winds":1,"seats":3}]'));
  await page.reload();
  await expect(page.locator('#record')).toContainText('平均 2.00 位');
  const tall = () => page.locator('#start > div').evaluate((one) => one.clientHeight);
  const before = await tall();
  await page.getByLabel('3 人', { exact: true }).check();
  // 人数を変えても、枠の大きさは変わらない
  expect(await tall()).toBe(before);
  // 成績は、人数ごとに分ける
  await expect(page.locator('#record')).toContainText('平均 1.00 位');
  await expect(page.getByRole('group', { name: '対面' }).getByLabel('トップ')).toBeDisabled();
  for (const who of ['下家', '上家']) await page.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  await page.getByRole('button', { name: '速く' }).click();
  await page.getByRole('button', { name: '打つ', exact: true }).click();
  const north = page.getByRole('button', { name: '北抜き' });
  await expect(async () => {
    await page.evaluate(() => { if (!document.querySelector('#actions button')) [...document.querySelectorAll<HTMLButtonElement>('#hand button:enabled')].at(-1)?.click(); });
    await expect(north).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 60_000, intervals: [30] });
  await north.click();
  // 抜いた分は、すぐに引き直す
  await expect(page.locator('#hand button')).toHaveCount(14);
  await page.getByRole('button', { name: '全自動' }).click();
  await expect(page.locator('#points tr')).toHaveCount(3, { timeout: 90_000 });
  await expect(page.locator('#points')).not.toContainText('対面');
});

test('予約: 申し込むと控えが出て、開き直しても残っている', async ({ page }) => {
  await page.goto('reserve.html');
  await page.getByLabel('場所').selectOption({ index: 1 });
  await page.locator('#after').click();
  await page.locator('.day:enabled').first().click();
  await page.locator('#times label').first().click();
  await page.getByLabel('お名前').fill('テスト');
  await page.locator('label', { hasText: 'わからない' }).click();
  await page.getByRole('button', { name: '予約する' }).click();
  await expect(page.getByRole('alert')).toContainText('人間の方だけ');
  await page.locator('label', { hasText: 'はい' }).click();
  await page.getByRole('button', { name: '予約する' }).click();
  await expect(page.locator('#slips .slip')).toHaveCount(1);
  await expect(page.locator('#slips')).toContainText('皇紀');
  await page.reload();
  await expect(page.locator('#slips .slip')).toHaveCount(1);
});

test('図: CI とコードの依存関係を切り替えて、箱を押すとつながりだけが残る', async ({ page }) => {
  await page.goto('ci.html#deps');
  await expect(page.locator('#view svg title')).toHaveText('コードの依存関係（全部）');
  const wide = () => page.locator('#view svg').evaluate((svg) => svg.getBoundingClientRect().width);
  const before = await wide();
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: '拡大' }).click();
  expect(await wide()).toBeGreaterThan(before * 2);
  // 拡大すると、真ん中に箱があるとは限らない。全体に戻して押す。スマホでは箱の高さが 2px もないが、いちばん近い箱が選ばれる
  await page.getByRole('button', { name: '全体' }).click();
  const at = await page.locator('#view svg rect[data-n]').evaluateAll((boxes) => {
    const middles = boxes.map((box) => { const { x, y, width, height } = box.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; });
    const far = (one: { x: number; y: number }) => Math.hypot(one.x - innerWidth / 2, one.y - innerHeight / 2);
    return middles.reduce((best, one) => far(one) < far(best) ? one : best);
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#view svg.pick')).toBeVisible();
  expect(await page.locator('#view .wire.on').count()).toBeGreaterThan(0);
  expect(await page.locator('#view .wire:not(.on)').count()).toBeGreaterThan(100);
  await page.getByRole('link', { name: 'CI', exact: true }).click();
  await expect(page.locator('#view svg title')).toHaveText('CI の処理フロー（全部）');
});

test('図: 縮めたままでも、箱のそばを押せば、いちばん近い箱が選ばれる', async ({ page }) => {
  await page.goto('ci.html#deps');
  await expect(page.locator('#view svg title')).toHaveText('コードの依存関係（全部）');
  // どの箱にも乗っていなくて、箱から 3px から 12px のところ
  const at = await page.locator('#view svg rect[data-n]').evaluateAll((boxes) => {
    const all = boxes.map((box) => box.getBoundingClientRect());
    for (const { left, bottom } of all) for (let down = 3; down < 12; down++) {
      const [x, y] = [Math.round(left + 2), Math.round(bottom + down)];
      if (document.elementFromPoint(x, y)?.closest('#view') && all.every((one) => x < one.left - 1 || x > one.right + 1 || y < one.top - 1 || y > one.bottom + 1)) return { x, y };
    }
    throw new Error('空いているところがない');
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#view svg.pick rect.at')).toHaveCount(1);
});

test('図: 図が届く前にボタンを押しても、壊れない', async ({ page }) => {
  let send = () => {};
  const wait = new Promise<void>((done) => { send = done; });
  await page.route('**/ci.svg', async (route) => { await wait; await route.continue(); });
  await page.goto('ci.html');
  for (const name of ['拡大', '縮小', '全体']) await page.getByRole('button', { name }).click();
  send();
  await expect(page.locator('#view svg title')).toHaveText('CI の処理フロー（全部）');
});

test('別館: 入口から部屋へ行って、その場で動かせる', async ({ page }) => {
  await page.goto('');
  await page.getByRole('navigation', { name: '別館の部屋' }).getByRole('link', { name: 'むかしのゲーム機' }).click();
  const room = page.locator('#room');
  await expect(room.getByRole('heading', { name: 'むかしのゲーム機' })).toBeVisible();
  // ゲーム: 遊ぶと映る。書き間違えると、行の番号で教える
  await room.getByRole('button', { name: '遊ぶ', exact: true }).click();
  await expect(room.getByText('バイトのゲームです')).toBeVisible();
  await room.getByLabel('ゲームの中身').fill('cls\nほげ');
  await room.getByRole('button', { name: '遊ぶ', exact: true }).click();
  await expect(room.getByText(/^2 行目: /)).toBeVisible();
  // 絵: 光をたどるほど、できていく
  await page.getByRole('link', { name: '光で描く絵' }).click();
  await expect(room.getByText(/光 \d+ \/ 64 本/)).toBeVisible({ timeout: 20_000 });
  await room.getByRole('button', { name: '止める' }).click();
  // コンパイラ: 組み立て済みのものが、本当に数える
  await page.getByRole('link', { name: '日本語でプログラム' }).click();
  await expect(room.getByText('8 個のクイーンの置き方は 92 通り')).toBeVisible();
  await room.getByLabel('盤の大きさ').fill('6');
  await room.getByRole('button', { name: '動かす' }).click();
  await expect(room.getByText('6 個のクイーンの置き方は 4 通り')).toBeVisible();
  // 表計算と、動かない部屋の記録
  await page.getByRole('link', { name: '皇紀の表計算' }).click();
  await expect(room.frameLocator('iframe').getByText('今年は皇紀')).toBeVisible();
  // グラフ: 範囲を選ぶと増える。盛ったら、盛っていると書く
  const sheet = room.frameLocator('iframe');
  await expect(sheet.locator('figure')).toHaveCount(1);
  await sheet.locator('[data-at="1,1"]').click();
  await sheet.locator('[data-at="2,2"]').click({ modifiers: ['Shift'] });
  await sheet.getByRole('button', { name: 'グラフにする' }).click();
  await sheet.locator('figure').last().getByRole('button', { name: '盛る' }).click();
  await expect(sheet.getByText('B2:C3（盛っています）')).toBeAttached();
  await page.getByRole('link', { name: 'SQL データベース' }).click();
  await expect(room.getByText('手元では動いた', { exact: false }).first()).toBeVisible();
  await expect(room.getByText('ai-slop-main/projects/slopsql')).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(' / ')}`)).toEqual([]);
});

/** 別館の、自分のページを持つ部屋に入る */
const enter = async (page: Page, name: string) => { await page.goto(`annex.html#${name}`); return page.frameLocator('#room iframe'); };
/** 枠の高さが中身に合っていて（枠の中だけで巻き物にならない）、読み上げや色にも困らない */
const tidy = async (page: Page) => {
  await expect.poll(() => page.locator('#room iframe').evaluate((frame: HTMLIFrameElement) => frame.contentDocument!.documentElement.scrollHeight - frame.clientHeight)).toBeLessThanOrEqual(1);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(' / ')}`)).toEqual([]);
};

test('別館の将棋: 指すと指し返してきて、詰将棋も出る', async ({ page }) => {
  await page.goto('annex.html#slopshogi');
  const room = page.frameLocator('#room iframe');
  await room.getByRole('button', { name: '７七 自分の歩' }).click();
  await room.getByRole('button', { name: '７六 ここへ行ける' }).click();
  await expect(room.locator('#record li')).toHaveCount(2, { timeout: 15_000 });
  await room.getByRole('button', { name: '詰将棋' }).click();
  await expect(room.getByText('3 手詰めです')).toBeVisible({ timeout: 20_000 });
  await room.getByRole('button', { name: '教えて' }).click();
  await expect(room.getByText('はどうでしょう')).toBeVisible();
  // 枠の中だけで巻き物にならないよう、高さは中身に合っている
  expect(await page.locator('#room iframe').evaluate((frame: HTMLIFrameElement) => frame.contentDocument!.documentElement.scrollHeight - frame.clientHeight)).toBeLessThanOrEqual(1);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(' / ')}`)).toEqual([]);
});

test('別館の部屋: さわれる水', async ({ page }) => {
  const room = await enter(page, 'slopwater');
  const river = room.getByRole('button', { name: '川' });
  await expect(room.locator('#inks button, #said:not(:empty)').first()).toBeAttached();
  // WebGL 2 がないブラウザーでは、そう書いて、押せなくする
  if (await river.isDisabled()) await expect(room.locator('#said')).toContainText('WebGL 2 が使えません');
  else { await river.click(); await expect(river).toHaveAttribute('aria-pressed', 'true'); }
  await tidy(page);
});

test('別館の部屋: 手作りの CPU', async ({ page }) => {
  const room = await enter(page, 'slopcpu');
  await expect(room.locator('#part')).toContainText('部品');
  await room.getByRole('button', { name: '直したもので動かす' }).click();
  await expect(room.getByText(/\d+ 命令です。/)).toBeVisible();
  await tidy(page);
});

test('別館の部屋: リズムマシン', async ({ page }) => {
  const room = await enter(page, 'slopdrum');
  await room.getByRole('button', { name: 'おまかせ' }).click();
  await room.getByText('楽譜', { exact: true }).click();
  await room.getByRole('button', { name: 'この楽譜にする' }).click();
  await expect(room.getByText('読みました。')).toBeVisible();
  await tidy(page);
});

test('別館の部屋: 文で作る立体', async ({ page }) => {
  const room = await enter(page, 'slopcad');
  const print = room.getByRole('button', { name: '印刷のまね' });
  await expect(room.locator('#size, #said').filter({ hasText: /ミリ|WebGL 2/ })).toBeVisible({ timeout: 20_000 });
  // WebGL 2 がないブラウザーでは、そう書いて、押せなくする
  if (await print.isDisabled()) await expect(room.locator('#said')).toContainText('WebGL 2 が使えません');
  else { await print.click(); await expect(room.getByRole('button', { name: '3D プリンター用に保存（STL）' })).toBeEnabled(); }
  await tidy(page);
});

test('別館の部屋: スロップ電鉄', async ({ page }) => {
  const room = await enter(page, 'sloptrain');
  await room.getByLabel('ここから').selectOption({ index: 1 });
  await room.getByLabel('ここまで').selectOption({ index: 7 });
  await expect(room.locator('#found li').first()).toBeVisible();
  await tidy(page);
});

test('別館の部屋: しゃべる機械', async ({ page }) => {
  const room = await enter(page, 'slopvoice');
  await room.getByLabel('しゃべらせる文').fill('あいう');
  await expect(room.locator('#moras > *')).toHaveCount(3);
  await tidy(page);
});

test('別館の部屋: 雪の結晶を育てる', async ({ page }) => {
  const room = await enter(page, 'slopyuki');
  await room.getByRole('button', { name: '止める' }).click();
  await expect(room.locator('#stop')).toHaveAttribute('aria-pressed', 'true');
  await room.getByRole('slider', { name: '空の温度' }).fill('-5');
  await expect(room.locator('#coldness')).toContainText('5');
  await tidy(page);
});

test('別館の部屋: 汚しても読める QR', async ({ page }) => {
  const room = await enter(page, 'slopqr');
  await room.getByLabel('QR コードにする文').fill('いかがでしたか');
  await expect(room.locator('#said')).toHaveText('いかがでしたか');
  await room.getByRole('button', { name: '犬をのせる' }).click();
  await expect(room.locator('#mark')).not.toBeEmpty();
  await tidy(page);
});

test('別館の部屋: どこにもない土地の地図', async ({ page }) => {
  const room = await enter(page, 'slopchizu');
  await room.getByRole('button', { name: 'けずる' }).click();
  await expect(room.getByRole('button', { name: 'けずる' })).toHaveAttribute('aria-pressed', 'true');
  await room.getByRole('button', { name: '断面' }).click();
  await room.locator('#over').focus();
  for (const key of ['Space', 'Space', 'ArrowRight', 'ArrowRight', 'Space']) await page.keyboard.press(key);
  await expect(room.getByRole('img', { name: '断面。', exact: false })).toBeVisible();
  await tidy(page);
});

test('別館の部屋: カメに絵をかかせる', async ({ page }) => {
  const room = await enter(page, 'slopkame');
  await room.getByLabel('文（直すと、かき直す）').fill('100 すすむ ほげ');
  await expect(room.locator('#said')).toContainText('ほげ');
  await tidy(page);
});

test('別館の部屋: プリンを食べたのはだれ', async ({ page }) => {
  const room = await enter(page, 'slopsuiri');
  await expect(room.locator('#clues li').nth(3)).toBeVisible({ timeout: 30_000 });
  await room.getByRole('button', { name: 'ヒント' }).click();
  await expect(room.locator('#said')).not.toBeEmpty({ timeout: 30_000 });
  await tidy(page);
});

test('別館の部屋: 自分の字をフォントに', async ({ page }) => {
  const room = await enter(page, 'slopji');
  await expect(room.locator('#said')).toContainText('16 字');
  await room.getByRole('button', { name: '全部消す' }).click();
  await expect(room.getByText('まだ 1 字もありません。')).toBeVisible();
  await tidy(page);
});

test('別館の部屋: 会議室の空気', async ({ page }) => {
  const room = await enter(page, 'slopkuki');
  await room.getByRole('button', { name: '吐いた息' }).click();
  await expect(room.getByRole('button', { name: '吐いた息' })).toHaveAttribute('aria-pressed', 'true');
  const before = (await room.locator('#count').textContent())!;
  await room.getByRole('button', { name: '1 人減らす' }).click();
  await expect(room.locator('#count')).not.toHaveText(before);
  await expect(room.locator('#said')).not.toBeEmpty({ timeout: 20_000 });
  await tidy(page);
});

test('別館の部屋: 負けない石取り', async ({ page }) => {
  const room = await enter(page, 'slopishi');
  await room.getByRole('button', { name: '1・3・5・7' }).click();
  await expect(room.getByText('お先にどうぞ。', { exact: false })).toBeVisible();
  await room.getByRole('button', { name: '1 番めの山から 1 個' }).click();
  await room.getByRole('button', { name: '1 個取る' }).click();
  await expect(room.getByText('どう取っても、私が勝ちます。', { exact: false })).toBeVisible({ timeout: 10_000 });
  await tidy(page);
});

test('別館の部屋: 文で編む編みもの機', async ({ page }) => {
  const room = await enter(page, 'slopami');
  await room.getByLabel('模様の決め方（Lua）').fill('haba, dan = 8, 8\niro = {');
  await room.getByRole('button', { name: 'この模様で編む' }).click();
  await expect(room.locator('#said')).not.toBeEmpty();
  await room.getByRole('button', { name: '矢羽根' }).click();
  await expect(room.locator('#said')).not.toHaveClass(/bad/);
  await expect(room.getByLabel('模様の決め方（Lua）')).toHaveValue(/haba/);
  await tidy(page);
});

test('別館の部屋: 会議室から出る', async ({ page }) => {
  const room = await enter(page, 'slopdasshutsu');
  // 押すところは、どれもチェックボックスかラジオボタン。キーボードだけで、外に出る
  const press = async (...ids: string[]) => { for (const id of ids) await expect(async () => { await room.locator(`#${id}`).focus(); await page.keyboard.press('Space'); await expect(room.locator(`#${id}`)).toBeChecked({ timeout: 200 }); }).toPass(); };
  await press('start', 'v3', 'fridge', 'pudding', 'v4', 'fed', 'card');
  await press('v1', 'swipe', ...[2, 3, 4, 5, 6, 7].map((n) => `d1-${n}`), ...[2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `d2-${n}`), 'd3-2', 'd3-3', 'out');
  await expect(room.getByText('次の会議の部屋でした。')).toBeVisible();
  await tidy(page);
});

test('別館の部屋: 育てる人工無能', async ({ page }) => {
  const room = await enter(page, 'slopmuno');
  const say = async (text: string) => { await room.getByLabel('話しかける').fill(text); await room.getByRole('button', { name: '送る' }).click(); };
  await say('税金って何？');
  await expect(room.getByText('税金を、私は知りません。', { exact: false })).toBeVisible();
  await say('むずかしいものです');
  await expect(room.getByText('税金は、むずかしいもの。覚えました。')).toBeVisible();
  await tidy(page);
});

test('別館の部屋: 表で育てる温室', async ({ page }) => {
  const room = await enter(page, 'slopniwa');
  await expect(room.locator('#shelf button')).toHaveCount(6);
  await room.locator('#shelf button').nth(0).click();
  await room.locator('#shelf button').nth(1).click();
  await room.getByRole('button', { name: 'かけ合わせる' }).click();
  await expect(room.locator('#shelf button')).toHaveCount(7);
  await room.getByText('表を直接さわる').click();
  await room.getByRole('button', { name: '全部を八重に' }).click();
  await expect(room.getByRole('button', { name: /^1 番、.*八重/ })).toBeVisible();
  await tidy(page);
});

test('別館の部屋: 席替えを考える機械', async ({ page }) => {
  const room = await enter(page, 'slopseki');
  await room.getByRole('button', { name: '席替えする' }).click();
  await expect(room.locator('#said')).not.toBeEmpty();
  await room.getByRole('button', { name: 'かなわない会議' }).click();
  await room.getByRole('button', { name: '席替えする' }).click();
  await expect(room.locator('#wishes .bad').first()).toBeVisible();
  await tidy(page);
});

test('入口: 別館の部屋も、やりたいことで探せる', async ({ page }) => {
  await page.goto('');
  await page.getByLabel('何をしたいですか').fill('圧縮');
  await expect(page.getByText('別館に 1 部屋あります。')).toBeVisible();
  await expect(page.getByRole('link', { name: 'ファイルを小さくする' })).toBeVisible();
  await expect(page.locator('li:visible')).toHaveCount(0);
});

test('部屋の帯: 下の階へ、上の階へ、歩いて行ける', async ({ page }) => {
  await page.goto('reserve.html');
  await expect(page.getByRole('link', { name: /^下の階/ })).toHaveCount(0);
  for (const name of ['監視盤', 'CI とコードの図', 'スロップ検索', 'スロップ診断']) {
    await page.getByRole('link', { name: /^上の階/ }).click();
    await expect(page.locator('.sill h1')).toHaveText(name);
  }
  await page.getByRole('link', { name: /^下の階/ }).click();
  await expect(page.locator('.sill h1')).toHaveText('スロップ検索');
});

test('部屋の帯: 手提げ袋を押すと、持って帰るための 1 行が出て、写せる', async ({ page }) => {
  for (const name of ['game', 'admin', 'city']) {
    await page.goto(`${name}.html`);
    const take = page.locator('#take');
    await expect(take).toBeHidden();
    await page.getByRole('button', { name: '持って帰る' }).click();
    await expect(take.getByText(`takeout.ts ${name}`)).toBeVisible();
    await take.getByRole('button', { name: 'コピー' }).click();
    await expect(take.getByRole('button', { name: /^(コピーしました|選びました)$/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (name === 'game') expect((await new AxeBuilder({ page }).include('#take').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
    await take.getByRole('button', { name: '閉じる' }).click();
    await expect(take).toBeHidden();
  }
});

test('落下記録: 言葉と種類で探せて、SQL でも調べられる', async ({ page }) => {
  await page.goto('failures.html');
  await expect(page.locator('#said')).toHaveText('全部で 3 件');
  await page.getByLabel('落ちた理由を探す').fill('水そう');
  await expect(page.locator('#said')).toHaveText('3 件のうち 1 件');
  await expect(page.locator('#list li')).toContainText('20 分後に直りました: fix: 直した');
  // 長い行のログを開いても、ページは横に広がらない
  await page.getByText('ログ', { exact: true }).click();
  await expect(page.locator('#list pre')).toContainText('水そう');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(page).toHaveURL(/q=/);
  await page.getByLabel('落ちた理由を探す').fill('');
  await page.getByRole('button', { name: 'シェルの書き方' }).click();
  await expect(page.locator('#list h2')).toHaveText(['SC2086 (info): Double quote']);
  await page.getByRole('button', { name: '自分で止めた' }).click();
  await expect(page.locator('#list .stopped')).toContainText('30 分後に通りました');
  await page.getByText('SQL で調べる').click();
  await page.locator('#sql').fill('SELECT count(*) AS 数 FROM failures');
  await page.getByRole('button', { name: '調べる', exact: true }).click();
  await expect(page.locator('#table td')).toHaveText('3');
  await page.locator('#sql').fill('DELETE FROM failures');
  await page.getByRole('button', { name: '調べる', exact: true }).click();
  await expect(page.locator('#told')).toContainText(/readonly|read-only/i);
});

test('麻雀: 音が止められても、押せば、また鳴る', async ({ page }) => {
  test.setTimeout(180_000);
  // 出口の手前に耳を付けて、本当に波が出ているかを聞く
  await page.addInitScript(() => {
    const boxes: AudioContext[] = [];
    const ears: AnalyserNode[] = [];
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...rest: unknown[]) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...rest: unknown[]) {
      if (rest[0] instanceof AudioDestinationNode) { const ear = new AnalyserNode(this.context, { fftSize: 32768 }); ears.push(ear); boxes.push(this.context as AudioContext); connect.call(this, ear); }
      return connect.apply(this, rest);
    } as typeof AudioNode.prototype.connect;
    const loud = () => { const ear = ears.at(-1); if (!ear) return 0; const wave = new Float32Array(ear.fftSize); ear.getFloatTimeDomainData(wave); return wave.reduce((most, x) => Math.max(most, Math.abs(x)), 0); };
    Object.assign(window, { boxes, loud });
  });
  const loud = () => page.evaluate(() => (window as unknown as { loud(): number }).loud());
  const boxes = (job: 'count' | 'stop' | 'jam') => page.evaluate(async (what) => {
    const { boxes: all } = window as unknown as { boxes: AudioContext[] };
    const box = all.at(-1)!;
    // 起こしても起きない、こわれ方もある
    if (what === 'jam') box.resume = async () => {};
    if (what !== 'count') await box.suspend();
    return all.length;
  }, job);
  // 役満は、いちばん音が多い。途中の、一瞬の無音からも戻る
  await page.goto(`mahjong.html#${encodeURIComponent('国士無双')}`);
  if (await page.getByText('卓を出せませんでした').isVisible()) test.skip(true, 'このブラウザーには WebGL がない');
  await page.getByRole('button', { name: '速く' }).click();
  for (const who of ['下家', '対面', '上家']) await page.getByRole('group', { name: who }).getByLabel('軽い AI').check();
  await page.getByRole('button', { name: '打つ', exact: true }).click();
  await expect.poll(loud, { timeout: 30_000 }).toBeGreaterThan(0.05);
  // 飛ばす。押す前に演出が終わっていても、卓の真ん中を押すだけなので、何も起きない
  const { width, height } = page.viewportSize()!;
  await page.mouse.click(width / 2, height / 2);
  await expect(page.locator('#hand button').first()).toBeVisible({ timeout: 60_000 });
  // 全自動なら、牌の音が続く
  await page.getByRole('button', { name: '全自動' }).click();
  await expect.poll(loud, { timeout: 30_000 }).toBeGreaterThan(0.01);

  await boxes('stop');
  await page.locator('body').dispatchEvent('pointerup');
  await expect.poll(loud, { timeout: 30_000 }).toBeGreaterThan(0.01);
  expect(await boxes('count')).toBe(1);

  await boxes('jam');
  await page.locator('body').dispatchEvent('pointerup');
  await page.waitForTimeout(1200);
  await page.locator('body').dispatchEvent('pointerup');
  await expect.poll(() => boxes('count')).toBe(2);
  await expect.poll(loud, { timeout: 30_000 }).toBeGreaterThan(0.01);
});
