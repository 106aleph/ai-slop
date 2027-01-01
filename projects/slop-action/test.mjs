import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { addedLines, matcher } from './src/diff.mjs';
import { annotation, before, MARK, report, suggestion } from './src/report.mjs';
import { inspect, mend, rules, score } from './src/rules.mjs';

const words = (text, options) => inspect([{ line: 1, text }], rules(options)).hits.map((hit) => hit.word);

test('言葉を見つける', () => {
  assert.deepEqual(words('念のため、確認させていただきます。たぶん。'), ['念のため', 'させていただき', 'たぶん']);
  assert.deepEqual(words('Let us Delve into this seamless API 🚀✨'), ['Delve', 'seamless', '🚀✨']);
  assert.deepEqual(words('`たぶん` と [話](https://example.com/たぶん) https://example.com/念のため'), []);
  assert.deepEqual(words('雨が降った。'), []);
  assert.deepEqual(words('ワンストップ、たぶん', { words: 'ワンストップ = 店ではない', allow: 'たぶん' }), ['ワンストップ']);
  assert.deepEqual(words('a.b axb', { words: 'a.b' }), ['a.b'], '足した言葉の記号は、そのままの意味');
});

test('点数', () => {
  assert.equal(score([], 0), 0);
  assert.ok(score([{ weight: 2 }], 10) === score([{ weight: 2 }], 80));
  assert.ok(score([{ weight: 2 }], 1000) < 10);
  assert.ok(score(Array(100).fill({ weight: 5 }), 100) === 100);
});

test('足された行だけ', () => {
  const patch = '@@ -1,3 +1,4 @@\n 前\n-消した\n+足した\r\n+```\n ふつう\n@@ -10 +11,2 @@ 見出し\n+十一\n\\ No newline at end of file';
  assert.deepEqual(addedLines(patch), [
    { line: 2, text: '足した', code: false },
    { line: 3, text: '```', code: true },
    { line: 11, text: '十一', code: false },
  ]);
  const whole = ['````', '```', 'x', '````', '', '```', '', '', '', '', '十一'].join('\n');
  assert.deepEqual(addedLines(patch, whole).map((l) => l.code), [true, true, true]);
});

test('ファイルの名前', () => {
  const ok = matcher('**/*.md\n!docs/**\ndocs/a?.md');
  assert.deepEqual(['README.md', 'x/y.md', 'docs/x.md', 'docs/a1.md', 'a.mdx', 'amd'].map(ok), [true, true, false, true, false, false]);
});

test('コメントに、文章の書き方を持ちこませない', () => {
  const text = report({ files: [{ path: 'a|b.md', hits: [{ line: 1, column: 1, word: '<img src=x>@aleph|', weight: 1, reason: 'x' }] }], points: 50, letters: 9, url: 'https://github.com/a/b/blob/c' });
  assert.ok(text.includes('\\<img src=x\\>@\u200baleph\\|') && text.includes('a%7Cb.md#L1'), text);
  assert.equal(annotation('a,b:c', { line: 1, column: 2, word: '100%\n::error::', reason: '' }), '::notice file=a%2Cb%3Ac,line=1,col=2,title=スロップ::「100%25%0A::error::」。。');
});

/** GitHub のふりをする */
async function run({ files = [], comments = [], notes = [], texts = {}, inputs = {}, event, deny = false, broken = 0 }) {
  const asked = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url, 'http://x');
    asked.push([request.method, url.pathname, body && (JSON.parse(body).body ?? JSON.parse(body))]);
    const reply = (status, data) => response.writeHead(status).end(typeof data === 'string' ? data : JSON.stringify(data));
    assert.equal(request.headers.authorization, 'Bearer t');
    if (broken-- > 0) return reply(502, 'x');
    const page = (list) => list.slice((url.searchParams.get('page') - 1) * 100, url.searchParams.get('page') * 100);
    if (url.pathname.endsWith('/files')) return reply(200, page(files));
    if (url.pathname.includes('/contents/')) {
      const text = texts[decodeURIComponent(url.pathname.split('/contents/')[1])];
      return text === undefined ? reply(404, {}) : reply(200, text);
    }
    if (request.method === 'GET') return reply(200, page(url.pathname.includes('/pulls/') ? notes : comments));
    return deny ? reply(403, {}) : reply(201, {});
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const folder = await mkdtemp(join(tmpdir(), 'slop-action-'));
  const path = (name) => join(folder, name);
  await writeFile(path('event'), JSON.stringify(event ?? { pull_request: { number: 5, head: { sha: 'abc', repo: { full_name: 'fork/r' } } } }));
  await Promise.all(['output', 'summary'].map((name) => writeFile(path(name), '')));
  const child = spawn(process.execPath, ['src/main.mjs'], {
    env: {
      PATH: process.env.PATH, GITHUB_EVENT_PATH: path('event'), GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_OUTPUT: path('output'), GITHUB_STEP_SUMMARY: path('summary'),
      ...Object.fromEntries(Object.entries({ token: 't', paths: '**/*.md', comment: 'true', ...inputs }).map(([key, value]) => [`INPUT_${key.toUpperCase()}`, value])),
    },
  });
  let printed = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (printed += chunk));
  const code = await new Promise((done) => child.on('close', done));
  const result = { code, printed, asked, writes: asked.filter(([method]) => method !== 'GET'), output: await readFile(path('output'), 'utf8'), summary: await readFile(path('summary'), 'utf8') };
  server.close();
  await rm(folder, { recursive: true });
  return result;
}
const file = (filename, ...lines) => ({ filename, status: 'added', patch: `@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}` });

test('見つけて、コメントを書く', async () => {
  const many = Array.from({ length: 120 }, (_, i) => file(`src/${i}.js`, 'たぶん'));
  const result = await run({ files: [...many, file('a.md', '念のため。', '```', 'たぶん', '```'), { filename: 'big.md', status: 'added' }], texts: { 'a.md': '念のため。\n```\nたぶん\n```' } });
  assert.equal(result.code, 0, result.printed);
  assert.equal(result.writes.length, 1);
  const [method, path, body] = result.writes[0];
  assert.deepEqual([method, path], ['POST', '/repos/o/r/issues/5/comments']);
  assert.ok(body.startsWith(MARK) && body.includes('a.md:1') && body.includes('1 か所'), body);
  assert.match(result.output, /^count<<(\S+)\n1\n\1$/m);
  assert.ok(result.printed.includes('::notice file=a.md,line=1,col=1'));
  assert.ok(result.summary.includes('念のため'));
  assert.ok(result.asked.some(([, where]) => where === '/repos/fork/r/contents/a.md'), 'フォークの側から読む');
});

test('前のコメントがあれば、書き直す。人のものには触らない', async () => {
  const comments = [{ id: 1, user: { type: 'User' }, body: `${MARK} まね` }, { id: 2, user: { type: 'Bot' }, body: `${MARK}\n前` }];
  const again = await run({ files: [file('a.md', '雨が降った。')], comments });
  assert.deepEqual(again.writes.map(([method, path]) => [method, path]), [['PATCH', '/repos/o/r/issues/comments/2']]);
  assert.ok(again.writes[0][2].includes('見つかりませんでした'));
  const same = await run({ files: [file('a.md', '雨が降った。')], comments: [{ ...comments[1], body: again.writes[0][2] }] });
  assert.equal(same.writes.length, 0, '同じなら、書かない');
  assert.equal((await run({ files: [file('a.md', '雨が降った。')] })).writes.length, 0, '何もなければ、書かない');
});

test('失敗のしかた', async () => {
  const files = [file('a.md', 'いかがでしたか。たぶん。')];
  const over = await run({ files, inputs: { 'fail-above': '10' } });
  assert.equal(over.code, 1);
  assert.equal(over.writes.length, 1, '失敗でも、理由は書く');
  assert.equal((await run({ files, inputs: { 'fail-above': '100' } })).code, 0);
  assert.match((await run({ files, inputs: { 'fail-above': 'たくさん' } })).printed, /::error::fail-above は/);
  const banned = await run({ files, inputs: { 'fail-on': 'ないはずの言葉\nたぶん' } });
  assert.ok(banned.code === 1 && banned.printed.includes('::error file=a.md,line=1::「たぶん」'), banned.printed);
  assert.equal((await run({ files, inputs: { 'fail-on': 'ないはずの言葉' } })).code, 0);
  const denied = await run({ files, deny: true });
  assert.ok(denied.code === 0 && denied.printed.includes('権限がありません'));
  assert.equal((await run({ files, broken: 1 })).code, 0, '向こうの調子が悪ければ、やり直す');
  assert.equal((await run({ event: { ref: 'main' } })).asked.length, 0, 'PR でなければ、何もしない');
  assert.equal((await run({ files, inputs: { comment: 'false' } })).writes.length, 0);
});

test('わざと書いた行は、見のがす', () => {
  const look = (...lines) => inspect(lines.map((text, i) => ({ line: i + 1, text })), rules()).hits.map((hit) => hit.line);
  assert.deepEqual(look('たぶん <!-- slop-ok -->', 'たぶん', '<!-- slop-ok-next -->', 'たぶん', 'たぶん'), [2, 5]);
});

test('直せるところだけ直す', () => {
  const fix = (text) => mend(text, inspect([{ line: 1, text }], rules()).hits);
  assert.equal(fix('なお、念のため、`念のため` を確認させていただきます。たぶん。'), '`念のため` を確認します。たぶん。');
  assert.equal(fix('いかがでしたか？'), '');
  assert.equal(fix('たぶん'), undefined);
  assert.equal(fix("It's worth noting that it works."), 'it works.');
  assert.ok(suggestion('a ```` b').includes('\n`````suggestion\na ```` b\n`````'));
});

test('前の点数と比べる', async () => {
  const at = (points, last) => report({ files: [], points, letters: 9, last });
  assert.equal(before(undefined, 5), undefined);
  assert.equal(before(at(71), 20), 71);
  assert.equal(before(at(20, 71), 20), 71, '同じ点数なら、コメントは変わらない');
  assert.equal(before(at(20), 20), undefined);
  const files = [file('a.md', 'たぶん。')];
  const first = (await run({ files })).writes[0][2];
  assert.equal((await run({ files, comments: [{ id: 2, user: { type: 'Bot' }, body: first }] })).writes.length, 0);
  const worse = await run({ files: [file('a.md', 'たぶん。いかがでしたか。')], comments: [{ id: 2, user: { type: 'Bot' }, body: first }] });
  assert.match(worse.writes[0][2], /前は \d+ 点。育っています/);
});

test('題と説明も調べる', async () => {
  const event = { pull_request: { number: 5, title: 'たぶん直した', body: '```\n念のため\n```\n以上です。', head: { sha: 'abc', repo: null } } };
  const result = await run({ event, inputs: { about: 'true', 'fail-on': 'たぶん' } });
  assert.match(result.output, /^count<<(\S+)\n2\n\1$/m);
  assert.ok(result.writes[0][2].includes('| この PR の題と説明 | たぶん |'), result.writes[0][2]);
  assert.ok(result.printed.includes('::error ::「たぶん」') && !result.printed.includes('::notice'), result.printed);
  assert.equal((await run({ event })).writes.length, 0, '頼まれなければ、見ない');
});

test('押せば直る提案を付ける', async () => {
  const files = [file('a.md', '雨。', '念のため、傘。', 'たぶん。')];
  const inputs = { suggest: 'true', comment: 'false' };
  const { writes } = await run({ files, inputs });
  assert.deepEqual(writes.map(([method, path]) => [method, path]), [['POST', '/repos/o/r/pulls/5/reviews']]);
  const [, , { commit_id, event, comments }] = writes[0];
  assert.deepEqual([commit_id, event, comments.length, comments[0].path, comments[0].line, comments[0].side], ['abc', 'COMMENT', 1, 'a.md', 2, 'RIGHT']);
  assert.ok(comments[0].body.endsWith('```suggestion\n傘。\n```'));
  const notes = [{ user: { type: 'Bot' }, path: 'a.md', body: comments[0].body }];
  assert.equal((await run({ files, inputs, notes })).writes.length, 0, '同じことは、2 回言わない');
  const denied = await run({ files, inputs, deny: true });
  assert.ok(denied.code === 0 && denied.printed.includes('提案を付けられません'));
});
