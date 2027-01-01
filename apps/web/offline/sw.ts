// 一度開いたページを、つながらないときにも出すための Service Worker。
// つながっているときは必ず GitHub の最新を見に行くので、古いページが残り続けることはない。
import { clientsClaim, setCacheNameDetails } from 'workbox-core';
import { registerRoute, setCatchHandler } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

declare const self: ServiceWorkerGlobalScope;
declare const PAGES: string[];

setCacheNameDetails({ prefix: 'ai-slop' });
self.skipWaiting();
clientsClaim();

const pages = new NetworkFirst({ cacheName: 'ai-slop-pages', networkTimeoutSeconds: 6 });
const contents = new NetworkFirst({ cacheName: 'ai-slop-contents', networkTimeoutSeconds: 8, plugins: [new ExpirationPlugin({ maxEntries: 400 })] });
const scope = new URL(self.registration.scope);

// 1 つ開いたら、ほかのページも持っておく。1 つ失敗しても、残りは入れる
self.addEventListener('install', (event) => {
  event.waitUntil(Promise.allSettled(PAGES.map(async (name) => {
    const url = new URL(name, scope).href;
    const response = await fetch(url, { cache: 'reload' });
    if (response.ok) await (await caches.open('ai-slop-pages')).put(url, response);
  })));
});

// 検索の ?q= などは、ページとしては同じもの
registerRoute(({ url }) => url.origin === scope.origin && url.pathname.startsWith(scope.pathname), ({ event, request, url }) => {
  const plain = new URL(url.pathname, url.origin).href;
  return pages.handle({ event, request: request.mode === 'navigate' || url.search ? new Request(plain) : request });
});
// 検索や街の中身。最後に読んだものを出す
registerRoute(({ url }) => ['https://api.github.com', 'https://raw.githubusercontent.com'].includes(url.origin) && url.pathname.includes('/106aleph/ai-slop/') && !url.pathname.endsWith('.safetensors'), contents);

setCatchHandler(async ({ request }) => (request instanceof Request ? request : new Request(request)).mode === 'navigate'
  ? new Response('<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>つながりません</title><p>つながっていないので、開けません。このページは、まだ持っていませんでした。</p>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })
  : Response.error());
