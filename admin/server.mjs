#!/usr/bin/env node
// 監視盤を本物につなぐ制御サーバー。
// 使い方: node admin/server.mjs （表示された URL を開く。止めるときは Ctrl+C）
//
// Docker を動かせるので、次の 4 つで守っている。
// - 127.0.0.1 でしか待たない
// - 起動するたびに変わる鍵がないと、何も教えないし、何もしない
// - 宛先（Host）が自分でない要求は断る。ほかのサイトからの呼び出しを防ぐため
// - 実行できるのは ACTIONS に書いた操作だけ。シェルは通さない

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PROJECTS = ['ai-slop', 'ai-slop-junk', 'ai-slop-k8s'];
const KEEP_LINES = 200;

const compose = (...args) => ['docker', 'compose', ...args];

// 設備。片方しかないものは、動かしたら勝手に終わる
export const UNITS = {
  PostgreSQL: { on: [compose('up', '-d', '--wait', 'slop-db')], off: [compose('stop', 'slop-db')] },
  Kubernetes: { on: [['bash', 'k8s/run.sh']], off: [['bash', 'k8s/run.sh', 'down']] },
  MicroVM: { on: [['bash', 'microvm/run.sh']] },
  コンテナ配布: { on: [['docker', 'run', '--rm', '--pull', 'always', 'ghcr.io/106aleph/ai-slop:latest']] },
};

// 部品。一覧は compose.yaml から読むので、増やしてもここは直さなくてよい
const FILES = { 'ai-slop': 'compose.yaml', 'ai-slop-junk': 'junk/compose.yaml' };
export const PARTS = new Map();
for (const [project, file] of Object.entries(FILES)) {
  const [, body] = readFileSync(ROOT + file, 'utf8').split(/^services:$/m);
  const [services] = body.split(/^(?=\S)/m);
  for (const [, name, settings] of services.matchAll(/^  ([\w-]+):\n((?:(?:   .*)?\n)+)/gm)) {
    // restart: "no" の部品は、1 回動いたら終わる
    PARTS.set(`${project}/${name}`, { file, name, once: settings.includes('restart: "no"') });
  }
}

const unit = (way, verb) => (target) => Object.hasOwn(UNITS, target) && UNITS[target][way] && { name: `${target}を${verb}`, steps: UNITS[target][way] };
const part = (verb, command) => (target) => {
  const found = PARTS.get(target);
  return found && { name: `${found.name}を${verb}`, steps: [compose('-f', found.file, ...command(found))] };
};
const whole = (name, ...steps) => (target) => target === '全部' && { name, steps };
const project = (verb, ...command) => (target) => Object.hasOwn(FILES, target) && { name: `${FILES[target]} の部品を全部${verb}`, steps: [compose('-f', FILES[target], ...command)] };

// 「いい感じ」。頼まれた文字は psql の変数として渡し、SQL の一部にはしない
const psql = (...args) => compose('exec', '-T', 'slop-db', 'psql', '-qAt', '-U', 'slop', '-v', 'ON_ERROR_STOP=1', ...args);
const SCHEMA = readFileSync(`${ROOT}junk/iikanji/schema.sql`, 'utf8');
const iikanji = (target) => /^[^\p{Cc}]{1,20}$/u.test(target) && target.trim() !== '' && {
  name: `${target}をいい感じに`,
  steps: [compose('up', '-d', '--wait', 'slop-db'), psql('-v', `what=${target}`)],
  // 表がなければ作ってから頼む。最後のコマンドに渡す
  input: `SET client_min_messages = warning;\n${SCHEMA}\nSELECT いい感じにして(:'what');\n`,
};
const GOOD = `SELECT json_build_object('target', 対象, 'seconds', ceil(extract(epoch FROM upper(期間) - clock_timestamp())))
  FROM いい感じ WHERE 期間 @> clock_timestamp()`;

// 言い訳。在庫は junk/excuses.db にある。使ったあとに、残りも数える
// cargo がなければ、Docker の中でビルドして使う。どちらでも同じ在庫を使う
const IMAGE = 'ai-slop:excuses';
const BUILD = ['docker', 'build', '--target', 'excuses-build', '-t', IMAGE, '.'];
// 中では root なので、できたファイルを junk/ の持ち主に返しておく。返さないと、次に cargo で開けなくなる
const IN_DOCKER = '/src/target/release/excuses "$0" --db /junk/excuses.db; code=$?; chown "$(stat -c %u:%g /junk)" /junk/excuses.db; exit $code';
const excuses = (name, ...commands) => (target, { cargo }) => target === '全部' && {
  name,
  prepare: cargo ? [] : [BUILD],
  steps: commands.map((command) => (cargo
    ? ['cargo', 'run', '--quiet', '--manifest-path', 'junk/excuses/Cargo.toml', '--', command]
    : ['docker', 'run', '--rm', '--network', 'none', '-v', `${ROOT}junk:/junk`, IMAGE, 'sh', '-c', IN_DOCKER, command])),
};

// 操作の名前 → 記録に残す名前と、実行するコマンドの列。知らない相手なら何も返さない
const ACTIONS = {
  on: unit('on', '起動'),
  off: unit('off', '停止'),
  'part-on': part('起動', ({ name, once }) => (once ? ['run', '--rm', name] : ['up', '-d', name])),
  'part-off': part('停止', ({ name }) => ['stop', name]),
  'part-log': part('確認', ({ name }) => ['logs', '--no-color', '--tail', '40', name]),
  'project-on': project('起動', 'up', '-d'),
  'project-off': project('停止', 'down'),
  // partial は、一部だけだめだったときの終了コードと、その説明。番号は admin/open.sh と合わせる
  'screens-on': (target) => target === '全部' && {
    name: 'ほかの画面を起動',
    steps: [['bash', 'admin/open.sh']],
    partial: { 3: 'Kubernetes だけ使えません', 4: 'Kubernetes も建ちましたが、スロップを分散できませんでした' },
  },
  'screens-off': whole('ほかの画面を停止', ['bash', 'admin/open.sh', 'down']),
  iikanji,
  'excuse-use': excuses('言い訳を使用', 'use', 'list'),
  'excuse-restock': excuses('言い訳を入荷', 'restock', 'list'),
  'excuse-list': excuses('言い訳を確認', 'list'),
};

/** コマンドを 1 つ実行して、出力を 1 行ずつ渡す。input があれば標準入力に流す。signal で途中で止める。終了コードを返す。 */
export function execute([command, ...args], onLine, input, signal) {
  return new Promise((resolve) => {
    // bash の先で動いているものまで止められるように、1 つの組にして動かす
    const child = spawn(command, args, { cwd: ROOT, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], detached: true });
    const kill = (how) => {
      try {
        process.kill(-child.pid, how);
      } catch { /* もう終わっている */ }
    };
    let force;
    const stop = () => {
      kill('SIGTERM');
      force = setTimeout(kill, 10_000, 'SIGKILL');
    };
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
    // 読む前に相手が終わっても、結果は終了コードで分かる
    child.stdin?.on('error', () => {}).end(input);
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', onLine);
    child.on('error', (error) => {
      onLine(error.code === 'ENOENT' ? `${command} が入っていません` : error.message);
      resolve(127);
    });
    child.on('close', (code) => {
      clearTimeout(force);
      signal?.removeEventListener('abort', stop);
      resolve(code ?? 1);
    });
  });
}

const hasCargo = () => spawnSync('cargo', ['--version'], { stdio: 'ignore' }).status === 0;

export function createPanel({ key, port, run = execute, cargo = hasCargo() }) {
  const secret = Buffer.from(key);
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  let job = null;
  let stopper = null;

  async function services() {
    const found = {};
    const label = (name) => `{{.Label "com.docker.compose.${name}"}}`;
    const lines = [];
    const code = await run(
      ['docker', 'ps', '-a', '--format', [label('project'), label('service'), label('oneoff'), '{{.State}}', '{{.Status}}'].join('\t')],
      (line) => lines.push(line),
    );
    if (code !== 0) return { docker: false, services: found, reason: lines.at(-1) ?? '' };
    for (const line of lines) {
      const [project, service, oneoff, state, status] = line.split('\t');
      if (PROJECTS.includes(project) && oneoff !== 'True') found[`${project}/${service}`] = { state, status };
    }
    return { docker: true, services: found };
  }

  /** 今、いい感じのもの。PostgreSQL が止まっていれば、いい感じのものはない。 */
  async function good() {
    const lines = [];
    const code = await run(psql('-c', GOOD), (line) => lines.push(line));
    return code === 0 && lines[0] ? JSON.parse(lines[0]) : null;
  }

  function start(action, target) {
    const plan = Object.hasOwn(ACTIONS, action) ? ACTIONS[action](target, { cargo }) : undefined;
    if (!plan) return [404, { error: 'そのスイッチはありません' }];
    if (job?.running) return [409, { error: `${job.name}の途中です。1 つずつお願いします` }];
    const current = { id: (job?.id ?? 0) + 1, action, name: plan.name, running: true, ok: null, stopped: false, note: '', lines: [] };
    job = current;
    const { signal } = (stopper = new AbortController());
    const onLine = (line) => {
      // 色や進捗表示の制御文字は、記録紙に印刷できない
      current.lines.push(line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').slice(0, 500));
      if (current.lines.length > KEEP_LINES) current.lines.shift();
    };
    (async () => {
      let code = 0;
      // 準備の出力は、うまくいったら消す。結果だけを残すため
      for (const step of plan.prepare ?? []) if ((code = await run(step, onLine, undefined, signal)) !== 0 || signal.aborted) break;
      const ready = code === 0 && !signal.aborted;
      if (ready) current.lines = [];
      for (const step of ready ? plan.steps : []) {
        code = await run(step, onLine, step === plan.steps.at(-1) ? plan.input : undefined, signal);
        if (code !== 0 || signal.aborted) break;
      }
      current.stopped = signal.aborted;
      current.note = current.stopped ? '' : plan.partial?.[code] ?? '';
      current.ok = !current.stopped && (code === 0 || current.note !== '');
      current.running = false;
    })();
    return [202, { id: current.id }];
  }

  /** 動いている作業を止める。止まるまで少しかかることがある。 */
  function stop() {
    if (!job?.running) return [409, { error: '動いている作業はありません' }];
    stopper.abort();
    return [202, { id: job.id }];
  }

  const allowed = (request) => {
    const given = Buffer.from(String(request.headers['x-slop-key'] ?? ''));
    return given.length === secret.length && timingSafeEqual(given, secret);
  };

  const server = createServer(async (request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, {
        'Content-Type': `${type}; charset=utf-8`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
          "connect-src 'self' http://localhost:* https://raw.githubusercontent.com https://api.github.com",
      });
      response.end(body);
    };
    const json = (status, value) => send(status, 'application/json', JSON.stringify(value));

    if (!hosts.includes(request.headers.host)) return json(421, { error: '宛先が違います' });
    const { pathname } = new URL(request.url, 'http://localhost');

    if (request.method === 'GET' && ['/', '/index.html', '/infra.html'].includes(pathname)) {
      const file = `${ROOT}admin/${pathname === '/' ? 'index.html' : pathname.slice(1)}`;
      if (!existsSync(file)) return send(404, 'text/plain', 'まだありません。bash admin/open.sh で作られます');
      return send(200, 'text/html', readFileSync(file));
    }
    if (!pathname.startsWith('/api/')) return json(404, { error: '何もありません' });
    if (!allowed(request)) return json(403, { error: '鍵が違います。端末に表示された URL を開いてください' });
    if (request.method === 'GET' && pathname === '/api/state') {
      const parts = [...PARTS].map(([id, { file, name, once }]) => ({ id, file, name, once }));
      return json(200, { ...(await services()), parts, job });
    }
    if (request.method === 'GET' && pathname === '/api/iikanji') return json(200, { good: await good() });
    if (request.method === 'POST' && pathname === '/api/stop') return json(...stop());
    if (request.method === 'POST' && pathname === '/api/run') {
      let body = '';
      for await (const chunk of request) if ((body += chunk).length > 4096) return json(413, { error: '長すぎます' });
      let order;
      try {
        order = JSON.parse(body);
      } catch {
        return json(400, { error: 'JSON ではありません' });
      }
      return json(...start(String(order?.action), String(order?.target)));
    }
    return json(404, { error: '何もありません' });
  });
  return Object.assign(server, { stop });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.SLOP_PANEL_PORT ?? 18888);
  const key = randomBytes(24).toString('base64url');
  const panel = createPanel({ key, port });
  // Ctrl+C のときは、頼まれていた作業も一緒に止める
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      panel.stop();
      process.exit(0);
    });
  }
  panel
    .on('error', (error) => {
      console.error(error.code === 'EADDRINUSE' ? `ポート ${port} は使用中です。もう起動しているかもしれません` : error.message);
      process.exit(1);
    })
    .listen(port, '127.0.0.1', () => {
      console.log(`監視盤が本物につながりました。次の URL を開いてください。\n\n  http://localhost:${port}/#key=${key}\n`);
      console.log('この URL を知っていると Docker を操作できます。人に教えないでください。止めるときは Ctrl+C です。');
    });
}
