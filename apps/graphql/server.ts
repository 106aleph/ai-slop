#!/usr/bin/env node
// GraphQL の API。使い方: node apps/graphql/server.ts を動かして、表示された URL を開く
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { createYoga } from 'graphql-yoga';
import { createSlopSchema } from './schema.ts';

const FIRST = `# 上の ▶ を押して、動かすものを選んでください
query はじめに {
  slops(first: 3) { total next items { name title report { score verdict } } }
  search(query: "言い訳", limit: 3) { path line heading }
  kouki(year: 2027)
}

mutation 注文 { orderSlop(item: "付録", amount: 5) { id status } }

subscription 配達 { delivery(id: 1) { arrived amount status } }
`;

export function createApp(options = {}) {
  const yoga = createYoga({ schema: createSlopSchema(options), cors: false, graphiql: { title: 'ai-slop GraphQL', defaultQuery: FIRST }, logging: 'warn' });
  const app = new Hono();
  // ほかのサイトのページから、手元のサーバーを使わせない
  app.use(async (c, next) => {
    const host = c.req.header('host')?.replace(/:\d+$/, '') ?? '';
    return ['localhost', '127.0.0.1', '[::1]'].includes(host) ? next() : c.text('localhost から使ってください', 403);
  });
  app.get('/', (c) => c.redirect('/graphql'));
  app.get('/health', (c) => c.json({ status: 'ok', checked: true }));
  app.on(['GET', 'POST'], '/graphql', (c) => yoga.fetch(c.req.raw, {}));
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 14000);
  serve({ fetch: createApp().fetch, port, hostname: '127.0.0.1' }, () => console.log(`http://localhost:${port}/graphql を開いてください`));
}
