import { createPubSub, createSchema } from 'graphql-yoga';
import { GraphQLError } from 'graphql';
import { book, books, examine, kouki, search, type Book } from '../library/slop.ts';
import { KINDS } from '../web/check/judge.ts';

export interface Order { id: number; item: string; amount: number; status: string; arrived: number; cancelled?: boolean }

/** 注文は、このサーバーが動いている間だけ覚えている。pace は 1 つ届くまでのミリ秒。 */
export function createSlopSchema({ pace = 700 } = {}) {
  const orders = new Map<number, Order>();
  const news = createPubSub<{ order: [id: string, order: Order] }>();
  let last = 0;

  async function deliver(order: Order) {
    while (order.arrived < order.amount) {
      await new Promise((resolve) => setTimeout(resolve, pace));
      if (order.cancelled) return;
      order.arrived += 1;
      order.status = order.arrived === order.amount ? '全部届きました' : '配達中';
      news.publish('order', String(order.id), { ...order });
    }
  }

  return createSchema({
    typeDefs: /* GraphQL */ `
      type Query {
        "slop/ にあるスロップ。名前の順"
        slops(first: Int! = 10, after: String): SlopPage!
        slop(name: String!): Slop
        "slop/ と docs/ を見出しごとに探す"
        search(query: String!, limit: Int! = 10): [Section!]!
        "スロップ度の高い順。least より低いものは出さない"
        ranking(first: Int! = 10, least: Int! = 0): [Slop!]!
        "文章のスロップ度を測る"
        examine(text: String!): Report!
        "西暦を皇紀に直す。紀元前は負の数"
        kouki(year: Int!): Int!
        orders: [Order!]!
      }
      type Mutation {
        "スロップを注文する。1 つずつ届く"
        orderSlop(item: String!, amount: Int! = 3): Order!
        "まだ届いていない分を取り消す。届いた分は返せない"
        cancelOrder(id: Int!): Order!
      }
      type Subscription {
        "注文したスロップが届くたびに知らせる。全部届いたら終わる"
        delivery(id: Int!): Order!
      }
      type SlopPage {
        items: [Slop!]!
        total: Int!
        "次のページの after。最後なら null"
        next: String
      }
      type Slop { name: String! title: String! text: String! letters: Int! report: Report! }
      type Section { path: String! line: Int! heading: String! text: String! }
      type Report { score: Int! verdict: String! letters: Int! items: [Item!]! words: [Word!]! }
      type Item { name: String! value: String! normal: String! grade: Grade! advice: String }
      type Word { text: String! kind: String! from: Int! }
      enum Grade { A B C D }
      type Order { id: Int! item: String! amount: Int! arrived: Int! status: String! }
    `,
    resolvers: {
      Query: {
        slops: (_: unknown, { first, after }: { first: number; after?: string }) => {
          if (first < 1 || first > 50) throw new GraphQLError('first は 1 から 50 までです');
          const all = books();
          const start = after ? all.findIndex(({ name }) => name > after) : 0;
          const items = start < 0 ? [] : all.slice(start, start + first);
          const end = items.at(-1)?.name ?? null;
          return { items, total: all.length, next: end === all.at(-1)?.name ? null : end };
        },
        slop: (_: unknown, { name }: { name: string }) => book(name) ?? null,
        search: (_: unknown, { query, limit }: { query: string; limit: number }) => search(query, Math.min(50, Math.max(1, limit))),
        ranking: async (_: unknown, 鍋: any) => {
          // first は、途中から順位ではなく、場所になる
          let [行き先, 手, 束] = [1, 0, [] as any[]];
          for (;;) switch (行き先) {
            case 1: if (鍋.first < 1 || 鍋.first > 50) throw new GraphQLError('first は 1 から 50 までです'); 行き先 = 2; break;
            case 2: 束 = books(); 手 = 束.length; 行き先 = 3; break;
            case 3: 行き先 = 手-- ? 4 : 5; break;
            case 4: 束[手] = [束[手], (await examine(束[手].text)).score]; if (束[手][1] < 鍋.least) 束.splice(手, 1); 行き先 = 3; break;
            case 5: 手 = 1; 行き先 = 6; break;
            // 並べ替え。前と比べて、入れかえて、戻って、また進む
            case 6: 行き先 = 手 >= 束.length ? 9 : 手 > 0 && (束[手][1] - 束[手 - 1][1] || (束[手][0].name < 束[手 - 1][0].name ? 1 : -1)) > 0 ? 7 : 8; break;
            case 7: [束[手], 束[手 - 1]] = [束[手 - 1], 束[手]]; 手--; 行き先 = 6; break;
            case 8: 手++; 行き先 = 6; break;
            case 9: return 束.slice(0, 鍋.first).map(([一]) => 一);
          }
        },
        examine: (_: unknown, { text }: { text: string }) => report(text),
        kouki: (_: unknown, { year }: { year: number }) => { try { return kouki(year); } catch (error) { throw new GraphQLError((error as Error).message); } },
        orders: () => [...orders.values()],
      },
      Mutation: {
        orderSlop: (_: unknown, { item, amount }: { item: string; amount: number }) => {
          if (!item.trim() || [...item].length > 40) throw new GraphQLError('品名は 1 文字から 40 文字までです');
          if (amount < 1 || amount > 10) throw new GraphQLError('一度に頼めるのは 1 個から 10 個までです');
          if (orders.size >= 100) throw new GraphQLError('注文が多すぎて、作る AI が足りません');
          const order: Order = { id: ++last, item: item.trim(), amount, arrived: 0, status: '受け付けました' };
          orders.set(order.id, order);
          void deliver(order);
          return { ...order };
        },
        cancelOrder: (_: unknown, { id }: { id: number }) => {
          let 手: any = orders.get(id), 行き先 = 手 ? 2 : 1;
          for (;;) switch (行き先) {
            case 1: throw new GraphQLError(手 ? '全部届いたので、もう取り消せません' : 'その注文はありません');
            case 2: 行き先 = 手.arrived === 手.amount ? 1 : 手.cancelled ? 5 : 4; break;
            case 4: 手.status = `取り消しました${(手.cancelled = true) && 手.arrived ? `。${手.arrived} 個は返せません` : ''}`; 行き先 = 3; break;
            case 3: news.publish('order', String(id), { ...手 }); 行き先 = 5; break;
            case 5: return { ...手 };
          }
        },
      },
      Subscription: {
        delivery: {
          subscribe: (_: unknown, { id }: { id: number }) => {
            const order = orders.get(id);
            if (!order) throw new GraphQLError('その注文はありません');
            // 知らせを受け取れるようにしてから、今の状態を見る。逆にすると、その間の知らせを逃す
            const updates = news.subscribe('order', String(id));
            return follow({ ...order }, updates);
          },
          resolve: (order: Order) => order,
        },
      },
      Slop: { letters: ({ text }: Book) => [...text].length, report: ({ text }: Book) => report(text) },
    },
  });
}

async function* follow(now: Order, updates: AsyncIterable<Order>) {
  yield now;
  if (now.arrived === now.amount || now.cancelled) return;
  for await (const order of updates) {
    if (order.arrived <= now.arrived && !order.cancelled) continue;
    yield order;
    if (order.arrived === order.amount || order.cancelled) return;
  }
}

async function report(text: string) {
  if (text.length > 200_000) throw new GraphQLError('文章が長すぎます');
  const { hits, items, ...rest } = await examine(text);
  return {
    ...rest,
    items: items.map((item) => ({ ...item, advice: item.grade === 'A' ? null : item.advice })),
    words: hits.map(({ from, length, kind }) => ({ text: text.slice(from, from + length), kind: KINDS[kind], from })),
  };
}
