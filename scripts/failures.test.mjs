import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, explain, kindOf, open } from './failures.mjs';
import { query, took } from '../apps/web/failures/query.ts';

const log = (...lines) => `\uFEFF${lines.map((line) => `2027-01-01T09:12:37.8469260Z ${line}`).join('\n')}\n`;
const TEST = log('##[group]Run npm test', 'npm test', 'shell: /usr/bin/bash -e {0}', '##[endgroup]', 'ok 1 - 平気', 'not ok 2 - 魚がわかる', '  ---', "  location: '/x.test.ts:1:1'", "  error: 'README がない'", '##[error]Process completed with exit code 1.', 'Post job cleanup.', 'error: 後片付けの話');

test('ログから、落ちた理由だけを取り出す', () => {
  assert.equal(explain(TEST).reason, '魚がわかる\nREADME がない');
  assert.doesNotMatch(explain(TEST).log, /後片付け|shell:|2027-01-01T/);
  assert.equal(explain(log('##[group]Run x', "\x1b[31mweb/a.ts:2:17 - error TS2307: Cannot find module './A'\x1b[0m", '##[error]Process completed with exit code 2.')).reason, "web/a.ts:2:17 - error TS2307: Cannot find module './A'");
  // 理由らしい行がなければ、最後に言ったこと
  assert.equal(explain(log('##[group]Run x', '建ちませんでした', '╵', '##[error]Process completed with exit code 1.')).reason, '建ちませんでした');
  assert.equal(explain('').reason, 'ログに、理由が書いていない');
});

test('理由の種類を見分ける', () => {
  for (const [text, kind] of [['Lint\nIn a.sh line 2: SC2086 (info)', 'シェルの書き方'], ['Web\n中身を試す', 'テスト'], ['CI\nread ECONNRESET', '取りに行けない'], ['Policy\n参照が見つかりました', '禁止の言葉'], ['Web\n[webkit] › a.spec.ts:1:1 › 鳴く', 'ブラウザー'], ['?', 'そのほか']]) assert.equal(kindOf(text), kind, text);
});

test('集めて、探せて、直ったところもわかる。2 回集めても増えない', async () => {
  const db = await open(':memory:');
  const bad = { id: 1, name: 'Web', head_branch: 'feat/a', head_sha: 'aaa', created_at: '2026-12-31T15:00:00Z', display_title: 'feat: 水族館', event: 'pull_request' };
  const good = { ...bad, id: 2, head_sha: 'bbb', updated_at: '2026-12-31T15:30:00Z', display_title: 'fix: 直した' };
  const ask = async (path) => path.endsWith('/logs') ? TEST : { jobs: [{ id: 10, name: 'web', conclusion: 'failure', completed_at: '2026-12-31T15:10:00Z', html_url: 'https://example.com', steps: [{ name: '入れる', conclusion: 'success' }, { name: '中身を試す', conclusion: 'failure' }] }, { id: 11, name: 'browsers', conclusion: 'success' }] };
  const list = async function* (filter) { yield filter === 'status=failure' ? bad : good; yield { ...good, name: 'Lint', updated_at: '2026-12-31T15:11:00Z' }; };
  const only = async function* (filter) { if (filter === 'status=failure') yield bad; else yield* list(filter); };
  assert.equal(await collect(db, { ask, list: only }), 1);
  assert.equal(await collect(db, { ask, list: only }), 0);
  const find = (text, kind) => { const { sql, values } = query(text, kind); return db.prepare(sql).all(...values); };
  for (const words of ['README', '魚がわかる', '魚', 'がない 水族館', '']) assert.equal(find(words).length, 1, words);
  for (const words of ['ほかの話', '"', "' OR 1=1 --", '魚 鳥']) assert.equal(find(words).length, 0, words);
  assert.equal(find('', 'テスト').length, 1);
  assert.equal(find('', '型').length, 0);
  const [{ step, fixed_sha: sha, at, fixed_at: fixed }] = find('');
  assert.deepEqual([step, sha, took(at, fixed)], ['中身を試す', 'bbb', '20 分']);
});

test('やり直した実行は、前に落ちた分も残す。1 つも始まらなかった実行も、数に入れる', async () => {
  const db = await open(':memory:');
  const run = { id: 7, name: 'Web', head_branch: 'a', head_sha: 'aaa', created_at: '2026-12-31T15:00:00Z', updated_at: '2026-12-31T15:30:00Z', display_title: '題', event: 'push', run_attempt: 2, html_url: 'https://example.com/7' };
  const job = (id) => ({ id, name: 'web', conclusion: 'failure', completed_at: '2026-12-31T15:10:00Z', html_url: 'https://example.com', steps: [] });
  const jobs = { 7: [job(70)], 8: [] };
  const read = [];
  const ask = async (path) => { if (path.endsWith('/logs')) { read.push(path); return TEST; } const id = path.match(/runs\/(\d+)/)[1]; return path.includes('/jobs') ? { jobs: jobs[id] } : { ...run, conclusion: 'success' }; };
  const empty = { ...run, id: 8, run_attempt: 1, conclusion: 'failure' };
  const list = async function* (filter) { if (filter === 'status=failure') yield empty; };
  assert.equal(await collect(db, { ask, list, also: ['7'] }), 2);
  // もう一度やり直して、また落ちた
  jobs[7].push(job(71));
  const again = async function* (filter) { if (filter === 'status=failure') { yield empty; yield { ...run, run_attempt: 3, conclusion: 'failure' }; } };
  assert.equal(await collect(db, { ask, list: again }), 1);
  assert.equal(read.length, 2, '同じログは、2 回読まない');
  const { sql, values } = query('');
  assert.deepEqual(db.prepare(sql).all(...values).map(({ job: id, kind }) => [id, kind]).sort(([a], [b]) => a - b), [[-8, '始まらない'], [70, 'テスト'], [71, 'テスト']]);
});
