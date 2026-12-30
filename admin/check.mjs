#!/usr/bin/env node
// 監視盤の制御サーバーを起動して、スイッチが本当に効くか確かめる。CI 用。Docker がいる。

import { spawn } from 'node:child_process';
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
      if (!job.ok) console.error(job.lines.join('\n'));
      check(job.ok, `${job.name}: 成功`);
      return job;
    }
    await sleep(1000);
  }
}

const state = async (service) => (await ask('/api/state')).services[service]?.state;

check((await ask('/api/state', undefined, 'wrong')).status === 403, '鍵が違うと断られる');
check((await ask('/api/run', { action: 'on', target: '; rm -rf /' })).status === 404, '知らない操作は断られる');

await order('on', 'PostgreSQL');
check((await state('ai-slop/slop-db')) === 'running', 'PostgreSQL が動いている');
await order('off', 'PostgreSQL');
check((await state('ai-slop/slop-db')) === 'exited', 'PostgreSQL が止まっている');

check((await order('on', 'コンテナ配布')).lines.join().includes('3 回目'), '配布したコンテナがスロップを 3 回出した');
check((await order('on', 'MicroVM')).lines.join().includes('役目を終えました'), 'MicroVM が役目を終えた');

await order('on', 'Kubernetes');
check((await state('ai-slop-k8s/cluster')) === 'running', 'Kubernetes が動いている');
await order('off', 'Kubernetes');
check((await state('ai-slop-k8s/cluster')) === undefined, 'Kubernetes が消えた');

console.log('スイッチは本物です。');
process.exit(0);
