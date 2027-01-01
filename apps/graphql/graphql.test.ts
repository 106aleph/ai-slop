import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './server.ts';

const app = createApp({ pace: 5 });
const ask = (query: string, variables = {}, headers: Record<string, string> = {}) => app.request('http://localhost/graphql', { method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json', ...headers }, body: JSON.stringify({ query, variables }) });
const data = async (query: string, variables = {}) => { const body = await (await ask(query, variables)).json(); assert.equal(body.errors, undefined, JSON.stringify(body.errors)); return body.data; };
const problem = async (query: string) => (await (await ask(query)).json()).errors[0].message as string;

test('ページをたどると、全部を 1 回ずつ読める', async () => {
  const names: string[] = [];
  let after: string | null = null;
  let total = 0;
  do {
    const { slops }: { slops: { items: { name: string }[]; total: number; next: string | null } } = await data('query($after: String) { slops(first: 7, after: $after) { total next items { name } } }', { after });
    names.push(...slops.items.map(({ name }) => name));
    ({ next: after, total } = slops);
  } while (after);
  assert.equal(names.length, total);
  assert.equal(new Set(names).size, total);
});

test('1 回の問い合わせで、診断まで頼める', async () => {
  const { slop, examine, kouki, search } = await data('{ slop(name: "muse") { title letters report { score verdict } } examine(text: "たぶん完璧です。") { words { text kind } items { grade advice } } kouki(year: 2027) search(query: "縦読み") { path } }');
  assert.match(slop.title, /Muse/);
  assert.ok(slop.report.score > 0);
  assert.deepEqual(examine.words, [{ text: 'たぶん', kind: '逃げ' }, { text: '完璧', kind: '自信' }]);
  assert.ok(examine.items.every(({ grade, advice }: { grade: string; advice: string | null }) => (grade === 'A') === (advice === null)));
  assert.equal(kouki, 2687);
  assert.ok(search.length > 0);
  assert.equal((await data('{ slop(name: "../README") { title } }')).slop, null);
});

test('スロップ度の高い順に並ぶ', async () => {
  const { ranking } = await data('{ ranking(first: 50) { name report { score } } }');
  const scores = ranking.map(({ report }: { report: { score: number } }) => report.score);
  assert.ok(scores.length > 10);
  assert.deepEqual(scores, scores.toSorted((a: number, b: number) => b - a));
  assert.deepEqual((await data('{ ranking(first: 2) { name } }')).ranking.map(({ name }: { name: string }) => name), ranking.slice(0, 2).map(({ name }: { name: string }) => name));
  assert.equal((await data('{ ranking(least: 101) { name } }')).ranking.length, 0);
});

test('注文すると、1 つずつ届いて終わる', async () => {
  const { orderSlop } = await data('mutation { orderSlop(item: "付録", amount: 3) { id arrived } }');
  const response = await ask(`subscription { delivery(id: ${orderSlop.id}) { arrived status } }`, {}, { accept: 'text/event-stream' });
  assert.match(response.headers.get('content-type')!, /text\/event-stream/);
  const events = [...(await response.text()).matchAll(/^data: (\{.+\})$/gm)].map(([, json]) => JSON.parse(json!).data.delivery);
  const arrived = events.map((event) => event.arrived);
  assert.deepEqual(arrived, [0, 1, 2, 3].slice(-arrived.length));
  assert.equal(events.at(-1).status, '全部届きました');
});

test('断るべきものは断る', async () => {
  assert.match(await problem('mutation { orderSlop(item: "山", amount: 999) { id } }'), /10 個まで/);
  assert.match(await problem('mutation { orderSlop(item: " ") { id } }'), /品名/);
  assert.match(await problem('{ kouki(year: 0) }'), /0 以外/);
  assert.match(await problem('{ slops(first: 1000) { total } }'), /50 まで/);
  const outside = await app.request('http://evil.example/graphql', { method: 'POST', headers: { host: 'evil.example', 'content-type': 'application/json' }, body: '{"query":"{ orders { id } }"}' });
  assert.equal(outside.status, 403);
});
