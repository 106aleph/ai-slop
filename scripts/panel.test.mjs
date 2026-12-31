import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { PARTS, UNITS, createPanel, execute } from '../admin/server.mjs';

const KEY = 'test-key';

// Docker の代わりに、何を頼まれたかだけを覚える
async function withPanel(run, body, options = { cargo: true }) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = createPanel({ key: KEY, port, run, ...options });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const call = (method, path, { headers = {}, data } = {}) =>
    new Promise((resolve, reject) => {
      const options = { host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, 'x-slop-key': KEY, ...headers } };
      request(options, async (response) => {
        let text = '';
        for await (const chunk of response) text += chunk;
        resolve({ status: response.statusCode, text, headers: response.headers });
      }).on('error', reject).end(data && JSON.stringify(data));
    });
  try {
    await body(call);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('鍵がない要求、鍵が違う要求、宛先が違う要求は断る', async () => {
  const asked = [];
  await withPanel(async (step) => asked.push(step) && 0, async (call) => {
    for (const headers of [{ 'x-slop-key': '' }, { 'x-slop-key': 'test-kez' }, { 'x-slop-key': `${KEY}0` }]) {
      assert.equal((await call('GET', '/api/state', { headers })).status, 403);
      assert.equal((await call('POST', '/api/run', { headers, data: { action: 'on', target: 'PostgreSQL' } })).status, 403);
    }
    assert.equal((await call('POST', '/api/run', { headers: { host: 'evil.example' }, data: { action: 'on', target: 'PostgreSQL' } })).status, 421);
  });
  assert.deepEqual(asked, []);
});

test('決めた操作だけを、シェルを通さずに実行する', async () => {
  const asked = [];
  await withPanel(async (step) => asked.push(step) && 0, async (call) => {
    for (const [action, target] of [['on', 'なんでも'], ['on', 'PostgreSQL; rm -rf /'], ['on', 'constructor'], ['constructor', 'x'], ['off', 'MicroVM']]) {
      assert.equal((await call('POST', '/api/run', { data: { action, target } })).status, 404, `${action} ${target}`);
    }
    assert.deepEqual(asked, []);
    assert.equal((await call('POST', '/api/run', { data: { action: 'on', target: 'PostgreSQL' } })).status, 202);
  });
  assert.deepEqual(asked, UNITS.PostgreSQL.on);
});

test('部品の一覧を compose.yaml から読み、1 回きりのものを見分ける', async () => {
  assert.equal(PARTS.size, 32);
  assert.deepEqual([...PARTS.values()].filter(({ once }) => once).map(({ name }) => name), ['test', 'tally', 'go', 'python', 'rust', 'shell']);
  const asked = [];
  await withPanel(async (step) => asked.push(step.join(' ')) && 0, async (call) => {
    for (const [action, target, status] of [
      ['part-on', 'ai-slop/slop-cache', 202], ['part-on', 'ai-slop/test', 202], ['part-off', 'ai-slop-junk/junk-db', 202],
      ['project-off', 'ai-slop', 202], ['part-on', 'ai-slop/--help', 404], ['part-on', 'slop-cache', 404], ['project-on', 'toString', 404],
      ['screens-on', '全部', 202], ['screens-off', '全部', 202], ['screens-on', '半分', 404],
      ['excuse-use', '全部', 202], ['excuse-use', 'use', 404],
    ]) assert.equal((await call('POST', '/api/run', { data: { action, target } })).status, status, `${action} ${target}`);
  });
  assert.deepEqual(asked, [
    'docker compose -f compose.yaml up -d slop-cache', 'docker compose -f compose.yaml run --rm test',
    'docker compose -f junk/compose.yaml stop junk-db', 'docker compose -f compose.yaml down',
    'bash admin/open.sh', 'bash admin/open.sh down',
    ...['use', 'list'].map((command) => `cargo run --quiet --manifest-path junk/excuses/Cargo.toml -- ${command}`),
  ]);
});

test('「いい感じ」に頼まれた文字は、SQL にもシェルにも混ぜない', async () => {
  const asked = [];
  await withPanel(async (step, onLine, input) => asked.push({ step, input }) && 0, async (call) => {
    for (const [target, status] of [["'; DROP TABLE x", 202], ['', 404], ['  ', 404], ['改\n行', 404], ['あ'.repeat(21), 404]]) {
      assert.equal((await call('POST', '/api/run', { data: { action: 'iikanji', target } })).status, status, target);
    }
    assert.equal((await call('GET', '/api/iikanji')).text, '{"good":null}');
  });
  assert.equal(asked[1].step.at(-1), "what='; DROP TABLE x");
  assert.ok(asked[1].input.endsWith("SELECT いい感じにして(:'what');\n") && !asked[1].input.includes('DROP TABLE x'));
});

test('途中で頼まれたら断り、終わったら結果を残す', async () => {
  let finish;
  const run = (step, onLine) => {
    if (step[1] === 'ps') {
      onLine('ai-slop\tslop-db\tFalse\trunning\tUp 1 second');
      return Promise.resolve(0);
    }
    onLine('\x1b[32m作業中\x1b[0m');
    return new Promise((resolve) => (finish = resolve));
  };
  await withPanel(run, async (call) => {
    const order = { data: { action: 'on', target: 'Kubernetes' } };
    assert.equal((await call('POST', '/api/run', order)).status, 202);
    assert.equal((await call('POST', '/api/run', order)).status, 409);
    finish(1);
    const { services, job } = JSON.parse((await call('GET', '/api/state')).text);
    assert.deepEqual(services, { 'ai-slop/slop-db': { state: 'running', status: 'Up 1 second' } });
    assert.deepEqual([job.running, job.ok, job.lines], [false, false, ['作業中']]);
  });
});

test('Kubernetes だけだめだったときは、画面が開いたことも、だめだったことも伝える', async () => {
  for (const [code, expected] of [[0, [true, '']], [3, [true, 'Kubernetes だけ使えません']], [4, [true, 'Kubernetes も建ちましたが、スロップを分散できませんでした']], [1, [false, '']]]) {
    await withPanel(async (step) => (step[0] === 'bash' ? code : 0), async (call) => {
      await call('POST', '/api/run', { data: { action: 'screens-on', target: '全部' } });
      const { job } = JSON.parse((await call('GET', '/api/state')).text);
      assert.deepEqual([job.ok, job.note], expected, `終了コード ${code}`);
    });
  }
  // ほかの操作の 3 は、ただの失敗
  await withPanel(async (step) => (step[0] === 'bash' ? 3 : 0), async (call) => {
    await call('POST', '/api/run', { data: { action: 'on', target: 'Kubernetes' } });
    assert.equal(JSON.parse((await call('GET', '/api/state')).text).job.ok, false);
  });
});

test('cargo がなければ、言い訳は Docker の中でビルドして使う。準備の出力は、失敗したときだけ残す', async () => {
  for (const built of [true, false]) {
    const asked = [];
    await withPanel(async (step, onLine) => {
      if (step[1] === 'ps') return 0;
      asked.push(`${step[0]} ${step[1]} ${step.at(-1)}`);
      onLine(step[1] === 'build' ? 'ビルド中' : '仕様です');
      return step[1] === 'build' && !built ? 1 : 0;
    }, async (call) => {
      await call('POST', '/api/run', { data: { action: 'excuse-use', target: '全部' } });
      const { job } = JSON.parse((await call('GET', '/api/state')).text);
      assert.deepEqual([job.ok, job.lines], built ? [true, ['仕様です', '仕様です']] : [false, ['ビルド中']]);
    }, { cargo: false });
    assert.deepEqual(asked, built ? ['docker build .', 'docker run use', 'docker run list'] : ['docker build .']);
  }
});

test('頼んだ作業を途中で止めると、続きは動かさず、次を頼める', async () => {
  const asked = [];
  const run = (step, onLine, input, signal) => {
    if (step[1] === 'ps') return Promise.resolve(0);
    asked.push(step.at(-1));
    // 止められたのに、成功したと言って終わるコマンドもある
    return new Promise((resolve) => signal.addEventListener('abort', () => resolve(0)));
  };
  await withPanel(run, async (call) => {
    const state = async () => JSON.parse((await call('GET', '/api/state')).text).job;
    assert.equal((await call('POST', '/api/stop')).status, 409);
    await call('POST', '/api/run', { data: { action: 'excuse-use', target: '全部' } });
    assert.equal((await call('POST', '/api/stop', { headers: { 'x-slop-key': '' } })).status, 403);
    assert.equal((await state()).running, true);
    assert.equal((await call('POST', '/api/stop')).status, 202);
    const job = await state();
    assert.deepEqual([job.running, job.ok, job.stopped], [false, false, true]);
    assert.deepEqual(asked, ['use']);
    assert.equal((await call('POST', '/api/run', { data: { action: 'on', target: 'PostgreSQL' } })).status, 202);
  });
});

test('止めると、bash の先で動いているものまで止まる', async () => {
  const stopper = new AbortController();
  let child;
  const done = execute(['bash', '-c', 'sleep 60 & echo $!; wait'], (line) => {
    child = Number(line);
    stopper.abort();
  }, undefined, stopper.signal);
  assert.notEqual(await done, 0);
  assert.throws(() => process.kill(child, 0), { code: 'ESRCH' });
});

test('監視盤は配るが、ほかのファイルは配らない', async () => {
  await withPanel(async () => 0, async (call) => {
    const page = await call('GET', '/', { headers: { 'x-slop-key': '' } });
    assert.match(page.text, /スロップ中央監視盤/);
    assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
    for (const path of ['/server.mjs', '/../package.json', '/%2e%2e/package.json', '/.gitignore']) {
      assert.equal((await call('GET', path)).status, 404, path);
    }
  });
});
