#!/usr/bin/env node
// 監視盤の制御サーバーを起動して、スイッチが本当に効くか確かめる。CI 用。Docker がいる。

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const server = spawn('node', [fileURLToPath(new URL('server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => server.kill());

const url = await new Promise((resolve, reject) => {
  createInterface({ input: server.stdout }).on('line', (line) => line.includes('#key=') && resolve(new URL(line.trim())));
  server.on('exit', () => reject(new Error('制御サーバーが起動しませんでした')));
});
const key = url.hash.slice('#key='.length);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(path, body, given = key) {
  const response = await fetch(new URL(path, url), {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Slop-Key': given },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}

function check(ok, message) {
  if (!ok) {
    console.error(`エラー: ${message}`);
    process.exit(1);
  }
  console.log(`  ${message}`);
}

/** 1 つ頼んで、終わるまで待つ。 */
export async function order(action, target) {
  console.log(`==> ${target}: ${action}`);
  const { status, error } = await ask('/api/run', { action, target });
  check(status === 202, `頼めた${error ? `（${error}）` : ''}`);
  for (;;) {
    const { job } = await ask('/api/state');
    if (!job.running) {
      if (!job.ok || job.note) console.error(job.lines.join('\n'));
      // 一部だけの成功も、ここでは失敗として扱う。CI では全部動くはずなので
      const result = !job.ok ? '失敗' : job.note ? `一部だけ成功（${job.note}）` : '成功';
      check(result === '成功', `${job.name}: ${result}`);
      return job;
    }
    await sleep(1000);
  }
}

const state = async (service) => (await ask('/api/state')).services[service]?.state;

// 言い訳。監視盤で使うと、手元のコマンドで見ても減っている
async function checkExcuses() {
  const left = (job) => Number(job.lines.at(-1).match(/\d+/)[0]);
  const before = left(await order('excuse-list', '全部'));
  const used = await order('excuse-use', '全部');
  check(used.lines[0] !== '' && left(used) === before - 1, `言い訳が 1 つ減った（「${used.lines[0]}」 残り ${left(used)} 個）`);
  check(left(await order('excuse-restock', '全部')) === before - 1 + 18, '6 品が 3 個ずつ増えた');
}

// node admin/check.mjs excuses で、言い訳だけ確かめる
if (process.argv[2] === 'excuses') {
  await checkExcuses();
  process.exit(0);
}

check((await ask('/api/state', undefined, 'wrong')).status === 403, '鍵が違うと断られる');
check((await ask('/api/run', { action: 'on', target: '; rm -rf /' })).status === 404, '知らない操作は断られる');

await order('on', 'PostgreSQL');
check((await state('ai-slop/slop-db')) === 'running', 'PostgreSQL が動いている');
// 引用符が入っていても、SQL としては読まれない
const what = "README'); DROP--";
check((await order('iikanji', what)).lines.at(-1).startsWith(`${what}をいい感じにしました`), 'いい感じになった');
const { good } = await ask('/api/iikanji');
check(good.target === what && good.seconds > 800 && good.seconds <= 900, `PostgreSQL に聞いても、いい感じ（あと ${good.seconds} 秒）`);
check((await order('iikanji', '設計書')).lines.at(-1).endsWith('もういい感じではありません。'), 'いい感じのものは、同時に 1 つだけ');
await order('off', 'PostgreSQL');
check((await ask('/api/iikanji')).good === null, 'PostgreSQL が止まっていると、いい感じのものはない');
check((await state('ai-slop/slop-db')) === 'exited', 'PostgreSQL が止まっている');

check((await order('on', 'コンテナ配布')).lines.join().includes('3回目'), '配布したコンテナがスロップを 3 回出した');
check((await order('on', 'MicroVM')).lines.join().includes('役目を終えました'), 'MicroVM が役目を終えた');

// 一度も動いたことのない部品も、全部動かす
for (const [project, file] of [['ai-slop', 'compose.yaml'], ['ai-slop-junk', 'junk/compose.yaml']]) {
  await order('project-on', project);
  await sleep(20_000);
  const { parts, services } = await ask('/api/state');
  const broken = parts.filter((part) => part.file === file).filter(({ id, once }) => {
    const found = services[id];
    console.log(`    ${id}: ${found?.status ?? 'ありません'}`);
    return once ? !found?.status.startsWith('Exited (0)') && found?.state !== 'running' : found?.state !== 'running';
  });
  check(broken.length === 0, `${file} の部品が全部動いた${broken.length ? `（だめだったもの: ${broken.map(({ name }) => name)}）` : ''}`);
  await order('project-off', project);
}
check((await order('part-on', 'ai-slop-junk/go')).lines.join().includes('スロップ'), '1 つだけ動かすと、出力が見える');
await order('part-on', 'ai-slop/slop-api');
await sleep(6000);
check((await order('part-log', 'ai-slop/slop-api')).lines.join().includes('200 OK'), 'slop-api が 200 OK と書いている');
await order('part-off', 'ai-slop/slop-api');
check((await state('ai-slop/slop-api')) === 'exited', 'slop-api が止まっている');

await order('on', 'Kubernetes');
check((await state('ai-slop-k8s/cluster')) === 'running', 'Kubernetes が動いている');
await order('off', 'Kubernetes');
check((await state('ai-slop-k8s/cluster')) === undefined, 'Kubernetes が消えた');

await checkExcuses();

// ほかの画面。一覧は監視盤に書いてあるものを使う
const page = readFileSync(new URL('index.html', import.meta.url), 'utf8');
const screens = page.match(/http:\/\/localhost:\d{4,5}\/[^']*/g);
const opened = (address) => fetch(address, { signal: AbortSignal.timeout(4000) }).then(() => true, () => false);
await order('screens-on', '全部');
for (const address of screens) {
  let ok = false;
  for (let i = 0; i < 30 && !(ok = await opened(address)); i += 1) await sleep(2000);
  check(ok, `開けます: ${address}`);
}
await order('screens-off', '全部');
for (const address of screens) check(!(await opened(address)), `閉じています: ${address}`);

console.log('スイッチは本物です。');
process.exit(0);
