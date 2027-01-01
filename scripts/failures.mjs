#!/usr/bin/env node
// CI が落ちた理由のデータベース。落ちた実行を集めて、SQLite に入れて、探せるようにする。
//
//   node scripts/failures.mjs collect [実行の番号…]   GitHub から、新しく落ちた分を集める（GITHUB_TOKEN がいる）。
//     やり直して通った実行は、落ちた一覧から消えるので、番号で教える
//   node scripts/failures.mjs search 言葉…   理由とログから探す。3 文字より短い言葉でもよい
//   node scripts/failures.mjs top       よく落ちる理由の順位
//
// 置き場所は failures.sqlite（FAILURES_DB で変えられる）。本物は ci-failures ブランチにあって、
// .github/workflows/failures.yml が、落ちるたびに書き足す。ブラウザーからは docs/failures.html で探せる。
import { fileURLToPath } from 'node:url';
import { day, query } from '../apps/web/failures/query.ts';

const REPO = process.env.GITHUB_REPOSITORY ?? '106aleph/ai-slop';

/** 理由の種類。上から順に見て、最初に合ったもの */
export const KINDS = [
  ['作り直し忘れ', /git diff --exit-code|npm run build を実行して|で作り直してください|を作り直してください|撮り直してください|で描き直してください/],
  ['シェルの書き方', /\bSC\d{4}\b|shellcheck/],
  ['型', /error TS\d+|svelte-check.*[1-9]\d* ERRORS|mypy|type-check/i],
  ['禁止の言葉', /^Policy\b/],
  ['ブラウザー', /\[(?:chromium|firefox|webkit)\] ›/],
  ['テスト', /^\s*not ok |^FAIL|FAILED|AssertionError|assertion `?failed|failing tests?|strictly equal|中身を試す/m],
  ['時間切れ', /timed? ?out|exceeded the maximum execution time|時間切れ/i],
  ['取りに行けない', /ECONNRESET|ETIMEDOUT|ENOTFOUND|Could not resolve host|50[234] |toomanyrequests|rate limit|Connection reset|Unable to connect|failed to fetch/i],
  ['入れるものの食い違い', /ERESOLVE|npm error|unable to resolve|lockfile|version solving/i],
  ['組み立て', /error(?:\[E\d+\])?:|コンパイル|cannot find/i],
];
export const kindOf = (text) => KINDS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'そのほか';

const clean = (log) => log.replace(/^\uFEFF/, '').split(/\r?\n/).map((line) => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\x1b\[[\d;]*[A-Za-z]/g, '').trimEnd());

/** 落ちたステップのログから、理由らしい行と、その前後を取り出す */
export function explain(log) {
  const lines = clean(log);
  const end = lines.findIndex((line) => /^##\[error\]/.test(line));
  const stop = end < 0 ? lines.length : end;
  const start = lines.slice(0, stop).findLastIndex((line) => /^##\[group\]Run /.test(line));
  const part = lines.slice(Math.max(0, start), stop + 1).filter((line) => !/^##\[(?:end)?group\]|^shell: |^env:$|^ {2}[A-Z_]+: /.test(line));
  const found = [];
  const take = (text) => { const one = text.replace(/^[│\s]+/, '').trim().replace(/^##\[error\]/, '').slice(0, 300); if (one && !found.includes(one) && !/^error: (?:\||['"])|^Error Context:/.test(one)) found.push(one); };
  part.forEach((line, i) => {
    let hit;
    if ((hit = line.match(/^\s*not ok \d+ - (.+)/))) {
      take(hit[1]);
      const why = part.slice(i + 1, i + 14).findIndex((next) => /^\s+error: /.test(next));
      if (why >= 0) { const first = part[i + 1 + why].replace(/^\s+error: /, '').replace(/^'|'$/g, ''); take(/^\|-?$/.test(first) ? part[i + 2 + why] ?? '' : first); }
    } else if ((hit = line.match(/^\s+\d+\) (\[\w+\] › .+?)(?: ─+)?$/))) take(hit[1]);
    else if (/error TS\d+|\bERROR "|\bSC\d{4}\b.*:|^##\[error\](?!Process completed)|^[│\s]*(?:Error|error(?:\[E\d+\])?|fatal|npm error|AssertionError|TypeError|ReferenceError|FAIL\w*)\b[: ]/.test(line)) take(line);
  });
  if (!found.length) { const last = part.filter((line) => /[\p{L}\d]/u.test(line) && !/^##\[error\]Process completed|^\[command\]/.test(line)).at(-1); take(last ?? lines[stop] ?? 'ログに、理由が書いていない'); }
  return { reason: found.slice(0, 4).join('\n'), log: part.slice(-80).map((line) => line.length > 400 ? `${line.slice(0, 400)}…` : line).join('\n').slice(-8000).trim() };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS failures (
  job INTEGER PRIMARY KEY, run INTEGER NOT NULL, at TEXT NOT NULL,
  workflow TEXT NOT NULL, name TEXT NOT NULL, step TEXT NOT NULL,
  kind TEXT NOT NULL, reason TEXT NOT NULL, log TEXT NOT NULL,
  branch TEXT NOT NULL, sha TEXT NOT NULL, title TEXT NOT NULL, event TEXT NOT NULL, url TEXT NOT NULL,
  fixed_at TEXT, fixed_sha TEXT, fixed_title TEXT
);
CREATE INDEX IF NOT EXISTS failures_at ON failures (at);
CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5 (reason, log, title, step, workflow, content='failures', content_rowid='job', tokenize='trigram');
CREATE TRIGGER IF NOT EXISTS failures_in AFTER INSERT ON failures BEGIN
  INSERT INTO words (rowid, reason, log, title, step, workflow) VALUES (new.job, new.reason, new.log, new.title, new.step, new.workflow);
END;`;

export async function open(path) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return db;
}

async function api(path, { text = false } = {}) {
  for (let tries = 0; ; tries++) {
    const answer = await fetch(`https://api.github.com/repos/${REPO}/${path}`, { headers: { accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) } });
    if (answer.ok) return text ? answer.text() : answer.json();
    if (text && [404, 410].includes(answer.status)) return ''; // ログは 90 日で消える
    if (tries === 3) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
    await new Promise((done) => setTimeout(done, 2000 * 2 ** tries));
  }
}
async function* runs(filter) {
  for (let page = 1; ; page++) {
    const { workflow_runs: some } = await api(`actions/runs?${filter}&per_page=100&page=${page}`);
    yield* some;
    if (some.length < 100) return;
  }
}

/** ask は、GitHub に聞く関数。テストでは、作り物に替える。also は、落ちた一覧になくても見る実行の番号 */
export async function collect(db, { ask = api, list = runs, also = [] } = {}) {
  const seen = new Set(db.prepare('SELECT run FROM failures').all().map(({ run }) => run));
  const known = db.prepare('SELECT 1 FROM failures WHERE job = ?');
  const add = db.prepare('INSERT OR IGNORE INTO failures (job, run, at, workflow, name, step, kind, reason, log, branch, sha, title, event, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  let added = 0;
  const look = async (run) => {
    // filter=all で、やり直す前の分も出てくる
    const jobs = [];
    for (let page = 1; ; page++) { const { jobs: some } = await ask(`actions/runs/${run.id}/jobs?filter=all&per_page=100&page=${page}`); jobs.push(...some); if (some.length < 100) break; }
    for (const job of jobs.filter(({ conclusion }) => conclusion === 'failure' || conclusion === 'timed_out')) {
      if (known.get(job.id)) continue;
      const step = job.steps?.find(({ conclusion }) => conclusion === 'failure')?.name ?? '';
      const { reason, log } = explain(await ask(`actions/jobs/${job.id}/logs`, { text: true }));
      added += Number(add.run(job.id, run.id, job.completed_at ?? run.created_at, run.name, job.name, step, kindOf(`${run.name}\n${step}\n${reason}\n${log}`), reason, log, run.head_branch ?? '', run.head_sha, run.display_title, run.event, job.html_url).changes);
    }
    // ジョブが 1 つもないまま落ちた実行。ジョブの番号がないので、実行の番号を負の数にして使う
    if (!jobs.length && run.conclusion === 'failure') added += Number(add.run(-run.id, run.id, run.updated_at ?? run.created_at, run.name, '', '', '始まらない', 'ジョブが 1 つも始まらなかった', '', run.head_branch ?? '', run.head_sha, run.display_title, run.event, run.html_url).changes);
  };
  for (const id of also) await look(await ask(`actions/runs/${id}`));
  // やり直していない実行は、1 度見れば足りる
  for await (const run of list('status=failure')) if (!seen.has(run.id) || run.run_attempt > 1) await look(run);
  // 同じワークフローが、同じブランチで、次に通ったところを「直した」とする
  const waiting = db.prepare('SELECT DISTINCT workflow, branch, min(at) AS at FROM failures WHERE fixed_at IS NULL GROUP BY workflow, branch').all();
  const fix = db.prepare('UPDATE failures SET fixed_at = ?, fixed_sha = ?, fixed_title = ? WHERE fixed_at IS NULL AND workflow = ? AND branch = ? AND at < ?');
  for (const { workflow, branch } of waiting) {
    const good = [];
    for await (const run of list(`status=success&branch=${encodeURIComponent(branch)}`)) if (run.name === workflow) good.push(run);
    for (const { updated_at: at, head_sha: sha, display_title: title } of good.sort((a, b) => a.updated_at.localeCompare(b.updated_at))) fix.run(at, sha, title, workflow, branch, at);
  }
  return added;
}

async function main([what, ...words]) {
  const db = await open(process.env.FAILURES_DB ?? 'failures.sqlite');
  if (what === 'collect') { const added = await collect(db, { also: words.filter((word) => /^\d+$/.test(word)) }); console.log(`${added} 件を書き足しました（全部で ${db.prepare('SELECT count(*) AS n FROM failures').get().n} 件）`); db.exec('VACUUM'); return; }
  if (what === 'top') { for (const { kind, n } of db.prepare('SELECT kind, count(*) AS n FROM failures GROUP BY kind ORDER BY n DESC').all()) console.log(`${String(n).padStart(4)}  ${kind}`); return; }
  if (what === 'search' && words.length) {
    const { sql, values } = query(words.join(' '));
    const found = db.prepare(sql).all(...values);
    for (const one of found) console.log(`${day(one.at)}　${one.workflow} › ${one.step || one.name}（${one.kind}）\n  ${one.reason.replaceAll('\n', '\n  ')}\n  ${one.url}\n`);
    console.log(`${found.length} 件`);
    return;
  }
  console.error('使い方: node scripts/failures.mjs collect | search 言葉… | top');
  process.exitCode = 2;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
