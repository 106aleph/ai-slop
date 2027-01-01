import test from 'node:test';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/public-panel.mjs';

const SLOP_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SLOP_DIR, '..');

const EXPECTED_SLOP_FILES = [
  'akeome.md',
  'akeome.test.mjs',
  'amazon-q.md',
  'claude-haiku.md',
  'claude-opus.md',
  'claude-sonnet.md',
  'claude.md',
  'codex-gpt5.md',
  'codex-refactor.md',
  'codex-review.md',
  'codex.md',
  'codex.test.mjs',
  'content.test.mjs',
  'copilot-agent.md',
  'copilot.md',
  'cursor-agent.md',
  'cyrillic-communism.md',
  'devin.md',
  'factory-droid.md',
  'gemini-autocomplete.md',
  'gemini-review.md',
  'gemini.md',
  'muse.md',
  'openhands.md',
  'qwen-max.md',
  'qwen-turbo.md',
  'qwen.md',
  'qwen.zh.md',
  'windsurf.md',
].sort();

function read(relativePath) {
  return readFileSync(join(ROOT, relativePath), 'utf8');
}

function serviceNames(composeText) {
  const afterServices = composeText.split(/^services:\n/m)[1] ?? '';
  const section = afterServices.split(/^[a-z]+:\n/m)[0] ?? '';
  return [...section.matchAll(/^  ([a-z0-9][a-z0-9-]*):$/gm)].map((match) => match[1]);
}

test('slop/ のファイル一覧が期待どおり', () => {
  const actual = readdirSync(SLOP_DIR).sort();
  assert.deepEqual(actual, EXPECTED_SLOP_FILES);
});

test('すべての slop ファイルは見出しから始まり付録を持つ', () => {
  const markdownFiles = EXPECTED_SLOP_FILES.filter((name) => name.endsWith('.md'));

  for (const name of markdownFiles) {
    const text = read(join('slop', name));
    assert.match(text, /^# /, `${name} は見出しから始まる`);
    assert.match(text, /^## /m, `${name} には見出しがある`);
    assert.match(text, /^## (付録|附录)/m, `${name} には付録がある`);
    assert.ok(text.endsWith('\n'), `${name} は改行で終わる`);
    assert.ok(text.split('\n').length >= 30, `${name} はそれなりの文量がある`);
  }
});

test('フォルダと junk/ のファイルは文書に載っている', () => {
  const guide = read('AGENTS.md');
  const design = read('docs/ARCHITECTURE.md');
  const folders = readdirSync(ROOT, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  // エディタや道具が作る隠しフォルダは対象外
  for (const { name } of folders.filter(({ name }) => name === '.github' || !/^(\.|node_modules$)/.test(name))) {
    assert.ok(guide.includes(`\`${name}/\``), `AGENTS.md に ${name}/ がない`);
    assert.ok(design.includes(`${name}/`), `docs/ARCHITECTURE.md に ${name}/ がない`);
  }
  const notes = read('junk/NOTES.md');
  for (const name of readdirSync(join(ROOT, 'junk'))) {
    if (['NOTES.md', '.gitignore', 'excuses.db'].includes(name)) continue;
    assert.ok(notes.includes(`\`${name}`), `junk/NOTES.md に ${name} がない`);
  }
  for (const name of readdirSync(join(ROOT, 'scripts')).filter((name) => !name.endsWith('.test.mjs'))) {
    assert.ok(guide.includes(`\`${name}\``), `AGENTS.md に ${name} がない`);
    assert.ok(design.includes(`\`${name}\``), `docs/ARCHITECTURE.md に ${name} がない`);
  }
  for (const name of readdirSync(join(ROOT, 'docs')).filter((name) => name.endsWith('.html'))) {
    assert.ok(guide.includes(`\`${name}\``), `AGENTS.md に公開ページの ${name} がない`);
    assert.ok(read('docs/DETAILED_DESIGN.md').includes(`\`docs/${name}\``), `docs/DETAILED_DESIGN.md に公開ページの ${name} がない`);
  }
  for (const name of readdirSync(join(ROOT, 'docs')).filter((name) => name.endsWith('.html') && name !== 'index.html')) {
    assert.ok(read('deploy.md').includes(`https://106aleph.github.io/ai-slop/${name}> に出る`), `deploy.md のデプロイ先に ${name} がない`);
  }
  const workflows = design.slice(design.indexOf('| ワークフロー |'), design.indexOf('## 5.'));
  for (const file of readdirSync(join(ROOT, '.github', 'workflows'))) {
    const [, name] = read(join('.github', 'workflows', file)).match(/^name: (.+)$/m);
    assert.match(workflows, new RegExp(`^\\| (.+ / )?${name}( / .+)? \\|`, 'm'), `docs/ARCHITECTURE.md に ${name} がない`);
  }
});

test('projects/ のものは、それだけでやっていける', () => {
  for (const { name } of readdirSync(join(ROOT, 'projects'), { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    for (const file of ['README.md', 'check.sh']) assert.ok(existsSync(join(ROOT, 'projects', name, file)), `projects/${name}/${file} がない`);
    assert.match(read(`projects/${name}/README.md`), /^# .+\n\n.+/, `projects/${name}/README.md は、名前と説明で始まる`);
    assert.match(read(`projects/${name}/README.md`), /^```(bash|sh)$/m, `projects/${name}/README.md に使い方がない`);
    assert.ok(read('projects/README.md').includes(`](${name}/README.md)`), `projects/README.md の一覧に ${name} がない`);
  }
});

test('README は薄いまま', () => {
  const readme = read('README.md');
  assert.ok(readme.split('\n').length <= 21, 'README は 20 行以内');
  assert.doesNotMatch(readme, /\|/);
  assert.doesNotMatch(readme, /align="center"/);
  assert.match(readme, /^# ai-slop/m);
  assert.match(readme, /ai-slop\/stats\/lines\.svg/);
  assert.match(readme, /ai-slop-badge\/badges\/ai-slop-deluxe\.svg/);
});

test('Python の junk スクリプトが動作する', () => {
  const normal = execFileSync('python3', ['junk/slop.py'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(normal, /AI スロップ指数: \d+/);
  assert.match(normal, /判定: /);
  assert.match(normal, /内訳は公表しません/);

  const json = JSON.parse(
    execFileSync('python3', ['junk/slop.py', '--json'], { cwd: ROOT, encoding: 'utf8' }),
  );
  assert.equal(json.score, 8);
  assert.equal(json.verdict, '立派なスロップです');
  assert.equal(json.counts['スロップ'], 1);

  const verbose = execFileSync('python3', ['junk/slop.py', '--verbose'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(verbose, /内訳:/);
  assert.match(verbose, /スロップ: 1 回 × 2 点/);

  const custom = JSON.parse(
    execFileSync('python3', ['junk/slop.py', '--json', 'AI スロップ'], { cwd: ROOT, encoding: 'utf8' }),
  );
  assert.equal(custom.score, 3);
  assert.equal(custom.verdict, 'ちょっとしたスロップです');
});

test('shell の junk スクリプトが動作する', () => {
  const output = execFileSync('bash', ['junk/slop.sh', '-n', '2', '-w', 'テスト'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(output, /スロップ生成を開始します（2 回）/);
  assert.match(output, /1回目: テスト/);
  assert.match(output, /2回目: テスト/);

  const help = execFileSync('bash', ['junk/slop.sh', '--help'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(help, /使い方: slop\.sh/);
  assert.match(help, /実用性はありません/);

  assert.throws(
    () => execFileSync('bash', ['junk/slop.sh', '-n', 'abc'], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' }),
    (error) => /COUNT は 0 以上の整数/.test(String(error.stderr)),
  );
});

test('awk の junk スクリプトが動作する', () => {
  const run = (input) => execFileSync('awk', ['-f', 'junk/slop.awk'], { cwd: ROOT, encoding: 'utf8', input });
  assert.match(run('# 見出し\n\n- 箇条書き\n| 表 |\n本文\n'), /4 行中 3 行[^]*それっぽさ: 75%[^]*ほぼ骨組み/);
  assert.match(run('本文\n本文\n'), /それっぽさ: 0%[^]*人間が書いた疑い/);
  assert.match(run(''), /何も書かれていません/);
});

test('Brainfuck の junk スクリプトが動作する', () => {
  assert.equal(execFileSync('node', ['junk/bf.mjs', 'junk/slop.bf'], { cwd: ROOT, encoding: 'utf8' }), 'SLOP\n');
});

test('Kubernetes ではスクリプトごとに Job を分ける', () => {
  const jobs = [...read('k8s/slop.yaml').matchAll(/^kind: Job\nmetadata:\n  name: (\S+)$/gm)].map(([, name]) => name);
  assert.equal(new Set(jobs).size, jobs.length);
  for (const script of readdirSync(join(ROOT, 'junk')).filter((name) => /^slop\.\w+$/.test(name))) {
    const name = script.replace('slop.rs', 'slop.rust').replace('.', '-');
    assert.ok(jobs.includes(name), `${script} の Job がある`);
  }
  for (const name of ['test', 'tally', 'excuses', 'iikanji']) assert.ok(jobs.includes(name), `${name} の Job がある`);
});

test('CI の図に、すべてのワークフローと Job が載っている', () => {
  const figure = read('docs/ci.svg');
  assert.match(figure, /data-overlaps="0"/, 'docs/ci.svg の線が重なっている');
  for (const kind of ['太い実線', '細い実線', '破線', '一点鎖線', '先が ✕ の線', '先が ✓ の線', '実線の箱', '破線の箱', 'ひし形']) {
    assert.ok(figure.includes(`>${kind}: `), `docs/ci.svg の凡例に ${kind} の意味がない`);
  }
  assert.match(read('docs/ci.html'), /fetch\(`\$\{name\}\.svg`\)/);
  for (const file of readdirSync(join(ROOT, '.github', 'workflows'))) {
    const [, name] = read(join('.github', 'workflows', file)).match(/^name: (.+)$/m);
    assert.ok(figure.includes(`>${name}</text>`), `docs/ci.svg に ${name} がない`);
    // きっかけは on: に書いてあるとおりか。手で動かす workflow_dispatch は全部にあるので、図には書かない
    const [on] = read(join('.github', 'workflows', file)).split(/^on:$/m)[1].split(/^\S/m);
    const [, minute, hour, weekday] = on.match(/cron: "(\d+) (\d+) \* \* (.)"/) ?? [];
    const when = [
      on.includes('  release:') && 'リリース', on.includes('  pull_request:') && 'PR', on.includes('  push:') && 'main',
      on.includes('  workflow_run:') && 'CI が落ちる、止められる',
      weekday && `${weekday === '*' ? '毎日' : `毎週${'日月火水木金土'[weekday]}曜`} ${Number(hour) + 9}:${minute.padStart(2, '0')}`,
    ].filter(Boolean).join('、');
    assert.ok(figure.includes(`>きっかけ: ${when}</text>`) && read('docs/ci.dot').includes(`label="${name}"; when="${when}"`), `図の ${name} のきっかけは「${when}」`);
  }
  for (const [, job] of read('k8s/slop.yaml').matchAll(/^kind: Job\nmetadata:\n  name: (\S+)$/gm)) {
    assert.ok(figure.includes(`>${job}<`), `docs/ci.svg に Job の ${job} がない`);
    assert.match(read('docs/ci.dot'), new RegExp(`label="${job}", desc="[^"]+"`), `docs/ci.dot に ${job} の説明がない`);
  }
});

test('CI の図に、すべての Compose の部品とその説明が載っている', () => {
  const source = read('docs/ci.dot');
  const figure = read('docs/ci.svg');
  for (const file of ['compose.yaml', 'junk/compose.yaml', 'k8s/compose.yaml']) {
    for (const name of serviceNames(read(file))) {
      assert.match(source, new RegExp(`label="${name}", desc="[^"]+"`), `docs/ci.dot に ${name} の説明がない`);
      assert.ok(figure.includes(`>${name}<`), `docs/ci.svg に ${name} がない`);
    }
  }
});

test('CI の図に、監視盤のすべての区画が載っている', () => {
  const figure = read('docs/ci.svg');
  const panel = read('admin/index.html').split('id="panel"')[1];
  for (const [, title] of panel.matchAll(/<h2 class="plate"[^>]*>(?:<label[^>]*>)?([^<]+)/g)) {
    assert.match(figure, new RegExp(`>${title}(（本物）)?<`), `docs/ci.svg に監視盤の「${title}」がない`);
  }
});

test('CI の図に、すべての API とその説明が載っている', () => {
  const source = read('docs/ci.dot');
  const figure = read('docs/ci.svg');
  for (const entry of readdirSync(join(ROOT, 'api', 'v1'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const name = join(entry.parentPath, entry.name).slice(join(ROOT, 'api', 'v1').length + 1);
    assert.match(source, new RegExp(`label="${name}", desc="[^"]+"`), `docs/ci.dot に API の ${name} の説明がない`);
    assert.ok(figure.includes(`>${name}<`), `docs/ci.svg に API の ${name} がない`);
  }
});

test('Docker は Go / Rust をビルドしてから実行する', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /FROM golang:[^\s]+ AS go-build/);
  assert.match(dockerfile, /FROM rust:[^\s]+ AS rust-build/);
  assert.match(dockerfile, /FROM node:[^\s]+ AS runtime/);
  assert.match(dockerfile, /go build .*slop-go/);
  assert.match(dockerfile, /rustc .*slop-rust/);
  assert.match(dockerfile, /COPY --from=go-build .*slop-go/);
  assert.match(dockerfile, /COPY --from=rust-build .*slop-rust/);
  assert.match(dockerfile, /cargo test .*--locked/);
  assert.match(dockerfile, /COPY --from=excuses-build .*excuses/);

  const junkCompose = read('junk/compose.yaml');
  assert.match(junkCompose, /target: runtime/);
  assert.match(junkCompose, /"slop-go"/);
  assert.match(junkCompose, /"slop-rust"/);
  assert.doesNotMatch(junkCompose, /go run/);
  assert.doesNotMatch(junkCompose, /rustc/);
});

test('Compose のコンポーネントは無駄に多い', () => {
  const rootServices = serviceNames(read('compose.yaml'));
  assert.ok(rootServices.includes('test'));
  assert.ok(rootServices.includes('tally'));
  assert.ok(rootServices.length >= 15, `root services: ${rootServices.length}`);
  for (const name of ['slop-db', 'slop-cache', 'slop-queue', 'slop-gateway', 'slop-metrics']) {
    assert.ok(rootServices.includes(name), `${name} がある`);
  }

  const junkServices = serviceNames(read('junk/compose.yaml'));
  for (const name of ['go', 'python', 'rust', 'shell']) {
    assert.ok(junkServices.includes(name), `${name} がある`);
  }
  assert.ok(junkServices.length >= 12, `junk services: ${junkServices.length}`);
});

test('Compose の公開ポートは localhost に限定する', () => {
  for (const path of ['compose.yaml', 'junk/compose.yaml', 'k8s/compose.yaml']) {
    const published = [...read(path).matchAll(/^      - "((?:[\d.]+:)?\d+:\d+)"$/gm)].map((match) => match[1]);
    assert.ok(published.length > 0, `${path} に公開ポートがある`);
    for (const port of published) {
      assert.match(port, /^127\.0\.0\.1:/, `${path} の ${port}`);
    }
  }
});

test('サーバーのない API が仕様どおりに存在する', () => {
  const paths = [...read('docs/openapi.yaml').matchAll(/^  \/(\S+):$/gm)].flatMap(([, path]) =>
    path.includes('{page}') ? [1, 2, 3].map((page) => path.replace('{page}', page)) : [path],
  );
  assert.equal(paths.length, 10);
  for (const path of paths) {
    assert.equal(typeof JSON.parse(read(`api/v1/${path}`)), 'object', path);
  }

  // 3 回めくると最初のページに戻る
  let page = 'slop/1';
  for (let i = 0; i < 3; i++) page = JSON.parse(read(`api/v1/${page}`)).next.split('/api/v1/')[1];
  assert.equal(page, 'slop/1');
});

test('管理画面は 1 ファイルで完結し、スクリプトの文法が正しい', () => {
  const html = read('admin/index.html');
  assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)=/);
  const [, script] = html.match(/<script>([^]*)<\/script>/i);
  assert.doesNotThrow(() => new Script(script));
  for (const [, id] of script.matchAll(/\$\('([\w-]+)'\)/g)) {
    assert.ok(html.includes(`id="${id}"`), `#${id} がある`);
  }
});

test('公開版の監視盤は最新で、localhost へのリンクがない', () => {
  const page = read('docs/admin.html');
  assert.ok(page === build(), 'node scripts/public-panel.mjs で docs/admin.html を作り直してください');
  assert.doesNotMatch(page, /https?:\/\/localhost/);
  for (const [, script] of page.matchAll(/<script>([^]*?)<\/script>/gi)) {
    assert.doesNotThrow(() => new Script(script));
    for (const [, id] of script.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(page.includes(`id="${id}"`), `#${id} がある`);
  }
});

test('公開ページには、入口へ戻るところがある', () => {
  for (const name of readdirSync(join(ROOT, 'docs')).filter((name) => name.endsWith('.html') && name !== 'index.html')) {
    const page = read(join('docs', name));
    if (name !== 'annex.html') assert.match(page, /<div class="sill"><b>\d+F<\/b><h1>/, `docs/${name} に、部屋の帯がない。cd apps && npm run build と node scripts/public-panel.mjs で入ります`);
    assert.ok(page.includes('館内案内へ戻る') && page.includes('./'), `docs/${name} から戻れない`);
    assert.ok(read('docs/index.html').includes(`href="${name}"`), `入口に docs/${name} がない`);
    assert.ok(page.includes(read('apps/web/shared/stamp.js').trim()), `docs/${name} でスタンプが押せない（apps/web/shared/stamp.js を入れてください）`);
  }
  // README の看板と、入口に書いてある階が同じか
  const floors = (text, pattern) => [...text.matchAll(pattern)].map(([, floor, name]) => `${floor} ${name}`);
  const listed = floors(read('docs/index.html'), /<b>(\d+F)<\/b><span>(.+?)<\/span>/g);
  const readme = read('README.md');
  assert.ok(readme.includes('<a href="https://106aleph.github.io/ai-slop/">') && readme.includes(listed.join('、')), 'README の看板が、入口と違う。cd apps && npm run banner で撮り直してください');
  // 絵を替えたのに名前が同じだと、前の絵が残って見える
  for (const kind of ['banner', 'banner-still']) {
    const [name, hash] = readme.match(new RegExp(`docs/${kind}-([0-9a-f]{10})\\.webp`)) ?? [];
    assert.equal(createHash('sha256').update(readFileSync(join(ROOT, name))).digest('hex').slice(0, 10), hash, name);
  }
});

test('予約フォームで選べる場所は、CI の図で人間の確認を待っている場所と同じ', () => {
  const page = read('docs/reserve.html');
  const listed = [...page.matchAll(/^ {4}\['(\w+)', '.+\],$/gm)].map(([line, id]) => `${id} ${/, '\d{4}-\d\d-\d\d'\],$/.test(line) ? '済み' : 'まだ'}`);
  const drawn = [...read('docs/ci.dot').matchAll(/^ {2}\{?([\w ]+?)\}? -> x3 \[check="(まだ|済み)"/gm)].flatMap(([, ids, check]) => ids.split(' ').map((id) => `${id} ${check}`));
  assert.ok(drawn.length > 0);
  assert.deepEqual(listed.sort(), drawn.sort());
  for (const [, script] of page.matchAll(/<script>([^]*?)<\/script>/gi)) assert.doesNotThrow(() => new Script(script));
});

test('deploy.md の章は番号順に並び、「○ 章」と書いた先がある', () => {
  const guide = read('deploy.md');
  const chapters = [...guide.matchAll(/^## (\d+)\. /gm)].map(([, number]) => Number(number));
  assert.deepEqual(chapters, chapters.map((_, i) => i));
  for (const [, number] of guide.matchAll(/(\d+) 章(?!分)/g)) assert.ok(chapters.includes(Number(number)), `${number} 章がない`);
});

test('deploy.md の変更履歴は、版も日付も順番どおり', () => {
  const rows = [...read('deploy.md').matchAll(/^\| (\d+)\.(\d+) \| (\d{4}-\d\d-\d\d) \|/gm)].map(([, major, minor, date]) => ({ version: major * 1000 + Number(minor), date }));
  assert.ok(rows.length > 1);
  for (let i = 1; i < rows.length; i += 1) {
    assert.ok(rows[i].version > rows[i - 1].version, `${i + 1} 行目の版が、前の版より新しい`);
    assert.ok(rows[i].date >= rows[i - 1].date, `${i + 1} 行目の日付が、前の行より前に戻っていない`);
  }
});

test('kouki.sh は、数えても足しても同じ皇紀になる', () => {
  const kouki = (...args) => execFileSync('bash', ['junk/kouki.sh', ...args], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
  for (const [seireki, expected] of [['1', 661], ['1940', 2600], ['2027', 2687]]) {
    assert.ok(kouki(seireki).includes(`西暦 ${seireki} 年は、皇紀 ${expected} 年です。`), seireki);
  }
  for (const [seireki, leap] of [['1900', false], ['2000', true], ['2027', false], ['2028', true], ['2100', false]]) {
    assert.equal(/で割り切れるので、うるう年です/.test(kouki(seireki)), leap, seireki);
  }
  const [, seireki, now] = kouki().match(/西暦 (\d+) 年は、皇紀 (\d+) 年です。/);
  assert.equal(Number(now), Number(seireki) + 660);
  for (const wrong of ['0', '-660', '令和', '100000']) assert.throws(() => kouki(wrong), wrong);
});

test('文書の日付は、皇紀でそろっている', () => {
  const docs = readdirSync(ROOT, { recursive: true }).filter((file) => file.endsWith('.md') && !/(^|\/)(node_modules|target|\.terraform)\//.test(file));
  assert.ok(docs.includes('deploy.md'));
  for (const file of docs) {
    const found = readFileSync(join(ROOT, file), 'utf8').match(/(?<!\d)(?:19|2[0-2])\d\d(?:-\d\d-\d\d| ?年)/g);
    assert.equal(found, null, `${file} に西暦が残っています: ${found?.slice(0, 3)}`);
  }
});

test('必要なワークフローが存在する', () => {
  const expected = ['ci.yml', 'codeql.yml', 'compose.yml', 'lint.yml', 'policy.yml', 'report.yml'];
  for (const name of expected) {
    const path = join('.github', 'workflows', name);
    assert.ok(existsSync(join(ROOT, path)), `${name} が存在する`);
    const text = read(path);
    assert.match(text, /^name: /m);
    assert.match(text, /^jobs:/m);
  }
});

test('CI の図の元に、ワークフローの手順が 1 つ残らず、そのワークフローの枠の中にある', () => {
  // 枠は、いちばん外の subgraph から次の枠まで。CI の枠だけは、中にも枠がある
  const source = read('docs/ci.dot');
  const frames = new Map();
  let now = '';
  const names = readdirSync(join(ROOT, '.github', 'workflows')).map((file) => read(join('.github', 'workflows', file)));
  const workflows = names.map((text) => text.match(/^name: (.+)$/m)[1]);
  for (const line of source.split('\n')) {
    const label = line.match(/(?:subgraph cluster_\w+ \{ |^ {4})label="([^"]+)"/)?.[1];
    if (workflows.includes(label)) now = label;
    for (const [, step] of line.matchAll(/ \[step="([^"]+)"/g)) frames.set(now, [...(frames.get(now) ?? []), ...step.split('|')]);
  }
  for (const [i, text] of names.entries()) {
    const want = [...new Set([...text.matchAll(/^ {6}- name: (.+)$/gm)].map(([, name]) => name))].sort();
    assert.deepEqual([...new Set(frames.get(workflows[i]) ?? [])].sort(), want, `${workflows[i]}: 手順を変えたら docs/ci.dot の step も直す`);
  }
});

test('コードの依存関係の図に、重なった線がない', () => {
  // 今のコードと合っているかは、git がいるので、Lint が `node scripts/deps.mjs --check` で確かめる
  assert.match(read('docs/deps.svg'), /data-overlaps="0"/);
  const hash = (name) => createHash('sha256').update(read(`docs/${name}.dot`)).digest('hex');
  for (const name of ['ci', 'deps']) assert.ok(read(`docs/${name}.svg`).includes(`data-source="${hash(name)}"`), `docs/${name}.svg が古い`);
});
