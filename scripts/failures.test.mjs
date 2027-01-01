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

test('何が、どう違って落ちたかまで書く', () => {
  const reason = (...lines) => explain(log('##[group]Run x', '##[endgroup]', ...lines, '##[error]Process completed with exit code 1.')).reason;
  assert.equal(reason('✖ failing tests:', '✖ 止めると止まる (6.5ms)', '  AssertionError [ERR_ASSERTION]: Missing expected exception.'), '止めると止まる\nAssertionError [ERR_ASSERTION]: Missing expected exception.');
  assert.equal(reason('✖ 同じ (1ms)', '  AssertionError: Expected values to be strictly deep-equal:', '  + actual - expected', '    [', "  +   'まだ',", "  -   '済み',"), "同じ\nAssertionError: Expected values to be strictly deep-equal:\n+ 'まだ',\n- '済み',");
  assert.equal(reason("    Error: expect(locator).toBeVisible() failed", '', "    Locator:  locator('h1')", '    Expected: visible', '    Received: hidden'), "locator('h1') は、visible のはずが、hidden");
  assert.equal(reason("    Error: expect(locator).toBeVisible() failed", "    Locator: locator('h1')", '    Expected: visible', '    Error: element(s) not found'), "locator('h1') は、visible のはずが、見つからない");
  assert.equal(reason('    Error: expect(received).toEqual(expected) // deep equality', '    - Array []', '    + Array [', '    +   "はみ出し",', '    + ]'), 'ないはずのもの: "はみ出し"');
  assert.equal(reason('In a.sh line 7:', 'x=mix test', '^-- SC2209 (warning): Use var=$(command)'), 'a.sh:7 SC2209 Use var=$(command)');
  assert.equal(reason('ERROR: test_round_trip (test_slopgpt.TokenizerTest)', 'ValueError: Probabilities contain NaN'), 'test_round_trip\nValueError: Probabilities contain NaN');
  assert.equal(reason("#7 6.5 E: Package 'ocaml-nox' has no installation candidate"), "E: Package 'ocaml-nox' has no installation candidate");
  assert.equal(reason('│ test-vgmbc   0/1     Completed   0   13s', '│ tally-t2xp4  0/1     Error       0   13s', '│ 失敗した Job があります'), 'Job の tally が失敗');
});

test('理由の種類を見分ける', () => {
  for (const [text, kind] of [['Lint\nIn a.sh line 2: SC2086 (info)', 'シェルの書き方'], ['Web\n中身を試す', 'テスト'], ['CI\nread ECONNRESET', '取りに行けない'], ['Policy\n参照が見つかりました', '禁止の言葉'], ['Web\n[webkit] › a.spec.ts:1:1 › 鳴く', 'ブラウザー'], ['Lint\ndocs/deps.dot が古いです', '作り直し忘れ'], ['?', 'そのほか']]) assert.equal(kindOf(text), kind, text);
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

test('始まらなかった理由は、分かるときだけ書く。読み方を変えたら、前の記録も読み直す', async () => {
  const db = await open(':memory:');
  const run = { id: 9, name: 'CI', head_branch: 'slop/1', head_sha: 'ddd', head_repository: { full_name: 'yoso/ai-slop', owner: { login: 'yoso' } }, conclusion: 'failure', created_at: '2026-12-30T14:29:50Z', updated_at: '2026-12-30T14:36:48Z', display_title: '題', event: 'pull_request', html_url: 'https://example.com/9' };
  let pulls = [];
  const ask = async (path) => path.endsWith('/logs') ? TEST : path.startsWith('pulls?') ? pulls : path.includes('/jobs') ? { jobs: [] } : run;
  const list = async function* (filter) { if (filter === 'status=failure') yield run; };
  const reason = (job) => db.prepare('SELECT reason FROM failures WHERE job = ?').get(job).reason;
  await collect(db, { ask, list });
  assert.match(reason(-9), /理由は、GitHub に残っていない/);
  pulls = [{ number: 232, head: { sha: 'ddd' }, closed_at: '2026-12-30T14:36:47Z', merged_at: '2026-12-30T14:36:47Z' }];
  db.exec("INSERT INTO failures (job, run, at, workflow, name, step, kind, reason, log, branch, sha, title, event, url) VALUES (90, 90, '2026', 'Web', 'web', '', 'そのほか', '╵', '', 'a', 'a', '題', 'push', 'x'); PRAGMA user_version = 0");
  await collect(db, { ask, list });
  assert.equal(reason(-9), 'フォークからの PR #232 が、ジョブの始まる前にマージされた');
  assert.equal(reason(90), '魚がわかる\nREADME がない');
  const { sql, values } = query('魚がわかる');
  assert.equal(db.prepare(sql).all(...values).length, 1, '探すほうの索引も、作り直す');
});

test('人が止めた実行だけを、止めた人と一緒に残す。自動の取り消しは、数に入れない', async () => {
  const db = await open(':memory:');
  const run = { name: 'Screens', head_branch: 'a', head_sha: 'aaa', created_at: '2026-12-29T22:23:49Z', updated_at: '2026-12-29T22:43:03Z', display_title: '題', event: 'pull_request', run_attempt: 1, conclusion: 'cancelled', html_url: 'https://example.com' };
  const job = (id, attempt = 1) => ({ id, name: `job${id}`, run_attempt: attempt, conclusion: 'cancelled', started_at: '2026-12-29T22:26:08Z', completed_at: '2026-12-29T22:43:03Z', html_url: 'https://example.com', steps: [{ name: '用意', conclusion: 'success' }, { name: '開く', conclusion: 'cancelled' }] });
  const jobs = { 1: [job(10), job(11)], 2: [job(20)], 3: [] };
  const notes = { 10: [], 11: [{ message: 'The run was canceled by @106aleph.' }], 20: [{ message: 'Canceling since a higher priority waiting request for CI-1 exists' }] };
  let asked = 0;
  const ask = async (path) => { asked++; const id = path.match(/\/(\d+)/)[1]; return path.endsWith('/logs') ? log('##[group]Run x', '起動中', '##[error]The operation was canceled.') : path.endsWith('/annotations') ? notes[id] : { jobs: jobs[id] }; };
  const list = async function* (filter) { if (filter === 'status=cancelled') for (const id of [1, 2, 3]) yield { ...run, id }; };
  assert.equal(await collect(db, { ask, list }), 1);
  const { sql, values } = query('', '自分で止めた');
  const [one] = db.prepare(sql).all(...values);
  assert.deepEqual([one.job, one.name, one.step, one.reason], [11, 'job10、job11', '開く', '106aleph の名義で止めた\n始めてから 17 分、「開く」の途中だった\n止めた理由は、GitHub に残っていない']);
  assert.match(one.log, /起動中/);
  asked = 0;
  assert.equal(await collect(db, { ask, list }), 0);
  assert.equal(asked, 0, '1 度見た取り消しは、2 度は聞かない');
});
