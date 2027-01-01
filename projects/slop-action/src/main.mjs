import { appendFile, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { addedLines, matcher } from './diff.mjs';
import { github, GitHubError } from './github.mjs';
import { annotation, before, MARK, report, suggestion } from './report.mjs';
import { inspect, mend, rules, score } from './rules.mjs';

const env = process.env;
const input = (/** @type {string} */ name) => (env[`INPUT_${name.toUpperCase()}`] ?? '').trim();

async function output(/** @type {string} */ name, /** @type {string | number} */ value) {
  const end = `end-${randomUUID()}`;
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`);
}

async function main() {
  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH ?? '', 'utf8'));
  const pull = event.pull_request;
  if (!pull) {
    console.log('PR ではないので、何もしません');
    return;
  }
  const limit = input('fail-above');
  if (limit && !(Number(limit) >= 0 && Number(limit) <= 100)) throw new Error(`fail-above は 0 から 100 の数です（${limit} になっています）`);

  const repo = env.GITHUB_REPOSITORY ?? '';
  const api = github({ token: input('token'), api: env.GITHUB_API_URL ?? 'https://api.github.com' });
  const wanted = matcher(input('paths') || '**/*.md');
  const list = rules({ words: `${input('words')}\n${input('fail-on')}`, allow: input('allow') });

  /** @type {import('./report.mjs').Found[]} */
  const files = [];
  /** @type {{ path: string, line: number, body: string }[]} */
  const notes = [];
  let letters = 0;
  if (input('about') === 'true') {
    const text = `${pull.title ?? ''}\n${pull.body ?? ''}`;
    const found = inspect(addedLines(['@@ -0,0 +1 @@', ...text.split('\n').map((line) => `+${line}`)].join('\n'), text), list);
    letters += found.letters;
    if (found.hits.length) files.push({ path: 'この PR の題と説明', about: true, hits: found.hits });
  }
  for (const file of await api.files(repo, pull.number)) {
    // patch がないのは、大きすぎるものと、画像など
    if (file.status === 'removed' || !file.patch || !wanted(file.filename)) continue;
    // コードの中かどうかは全文を見ないとわからないので、``` が出てくるときだけ取りに行く
    const from = pull.head.repo?.full_name ?? repo;
    const whole = /^[ +]\s*(```|~~~)|^@@ -\d+(,\d+)? \+(?!1,)/m.test(file.patch) ? await api.text(from, file.filename, pull.head.sha).catch(() => undefined) : undefined;
    const added = addedLines(file.patch, whole);
    const found = inspect(added, list);
    letters += found.letters;
    if (found.hits.length) files.push({ path: file.filename, hits: found.hits });
    for (const { line, text } of added) {
      const better = mend(text, found.hits.filter((hit) => hit.line === line));
      if (better !== undefined) notes.push({ path: file.filename, line, body: suggestion(better) });
    }
  }

  const hits = files.flatMap((file) => file.hits);
  const points = score(hits, letters);
  const url = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repo}/blob/${pull.head.sha}`;
  /** @type {any[] | undefined} */
  let talk;
  // 読めなくても、点数は出せる
  if (input('comment') !== 'false') talk = await api.comments(repo, pull.number).catch(() => []);
  const old = talk?.find((comment) => comment.user?.type === 'Bot' && comment.body?.startsWith(MARK));
  const body = report({ files, points, letters, url, last: before(old?.body, points) });

  // GitHub が出すのは 1 回に 10 個まで
  for (const line of files.filter(({ about }) => !about).flatMap(({ path, hits: own }) => own.map((hit) => annotation(path, hit))).slice(0, 10)) console.log(line);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${body}\n`);
  await output('score', points);
  await output('count', hits.length);
  console.log(`${points} 点、${hits.length} か所`);

  if (input('comment') !== 'false') {
    try {
      // 何もなくて、前にも書いていなければ、わざわざ書かない
      if (old) old.body === body || (await api.update(repo, old.id, body));
      else if (hits.length) await api.create(repo, pull.number, body);
    } catch (error) {
      // フォークから来た PR では、書く権限がもらえない。点数は出せているので、失敗にはしない
      if (!(error instanceof GitHubError) || (error.status !== 403 && error.status !== 404)) throw error;
      console.log('::warning::コメントを書く権限がありません。結果は、実行のまとめを見てください');
    }
  }
  if (input('suggest') === 'true' && notes.length) {
    try {
      // 前に言ったことは、くり返さない
      const said = new Set((await api.notes(repo, pull.number)).filter((note) => note.user?.type === 'Bot').map((note) => `${note.path}\n${note.body}`));
      const fresh = notes.filter(({ path, body: text }) => !said.has(`${path}\n${text}`)).slice(0, 20);
      if (fresh.length) await api.review(repo, pull.number, pull.head.sha, fresh);
    } catch (error) {
      if (!(error instanceof GitHubError) || ![403, 404, 422].includes(error.status)) throw error;
      console.log('::warning::直し方の提案を付けられませんでした');
    }
  }
  const banned = new Set(input('fail-on').split('\n').map((line) => line.trim()).filter(Boolean));
  for (const { path, about, hits: own } of files) for (const { line, word } of own) if (banned.has(word)) {
    console.log(`::error ${about ? '' : `file=${path.replaceAll('%', '%25').replaceAll(':', '%3A').replaceAll(',', '%2C')},line=${line}`}::「${word.replaceAll('%', '%25')}」は、足せないことになっています`);
    process.exitCode = 1;
  }
  if (limit && points > Number(limit)) {
    console.log(`::error::${points} 点です。${limit} 点までにしてください`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.log(`::error::${String(error?.message ?? error).replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
  process.exitCode = 1;
});
