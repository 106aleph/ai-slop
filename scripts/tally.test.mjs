import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./tally.mjs', import.meta.url));

// サンドボックスの git 設定（署名・hooks）を引き継がない、素の git 環境でテストする。
const ENV = { ...process.env };
for (const key of Object.keys(ENV)) {
  if (key.startsWith('GIT_CONFIG_')) delete ENV[key];
}

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    env: ENV,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function initRepo(dir) {
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  writeFileSync(
    join(dir, 'README.md'),
    '# test\n\n<!-- AI-LEADERBOARD:START -->\n<!-- AI-LEADERBOARD:END -->\n',
  );
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  cpSync(SCRIPT, join(dir, 'scripts', 'tally.mjs'));
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'chore: setup']);
}

function commitFiles(dir, message, files = {}) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
}

function runTally(dir, args = []) {
  return execFileSync(process.execPath, ['scripts/tally.mjs', ...args], {
    cwd: dir,
    env: ENV,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'ai-slop-tally-'));
}

test('shallow clone では集計せずにエラーで止まる', () => {
  const base = tempDir();
  try {
    const origin = join(base, 'origin');
    mkdirSync(origin);
    initRepo(origin);
    commitFiles(origin, 'feat: add slop', { 'slop/foo.md': '# foo\n' });

    const clone = join(base, 'clone');
    git(base, ['clone', '-q', '--depth', '1', `file://${origin}`, clone]);
    const before = readFileSync(join(clone, 'README.md'), 'utf8');

    assert.throws(
      () => runTally(clone),
      (error) => {
        assert.match(String(error.stderr), /shallow clone/);
        return true;
      },
    );
    assert.equal(readFileSync(join(clone, 'README.md'), 'utf8'), before);
    assert.match(before, /AI-LEADERBOARD:START/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('同数は同順位になり、集計コミットを除いた数字は収束する', () => {
  const dir = tempDir();
  try {
    initRepo(dir);
    const alice = 'Co-authored-by: Alice <1+alice@users.noreply.github.com>';
    const bob = 'Co-authored-by: Bob <2+bob@users.noreply.github.com>';
    const carol = 'Co-authored-by: Carol <3+carol@users.noreply.github.com>';

    commitFiles(dir, `feat: alice\n\n${alice}`, { 'slop/a.md': 'a\n' });
    commitFiles(dir, `feat: alice and bob\n\n${alice}\n${bob}`, { 'slop/b.md': 'b\n' });
    commitFiles(dir, `feat: bob and carol\n\n${bob}\n${carol}`, { 'slop/c.md': 'c\n' });

    const first = runTally(dir);
    assert.match(first, /🥇 \[Alice\]\(https:\/\/github\.com\/alice\) \(2\)/);
    assert.match(first, /🥇 \[Bob\]\(https:\/\/github\.com\/bob\) \(2\)/);
    assert.match(first, /🥉 \[Carol\]\(https:\/\/github\.com\/carol\) \(1\)/);
    assert.match(first, /全 4 コミット（人間の単独コミット: 1）/);
    assert.match(first, /集計コミット/);
    assert.doesNotMatch(first, /^\|/m);

    const help = runTally(dir, ['--help']);
    assert.match(help, /使い方: node scripts\/tally\.mjs/);

    const json = JSON.parse(runTally(dir, ['--json']));
    assert.equal(json.totals.aiCommits, 5);
    assert.equal(json.totals.totalCommits, 4);
    assert.equal(json.totals.humanSingleCommits, 1);
    assert.equal(json.ranking.find((person) => person.name === 'Alice').commits, 2);
    assert.deepEqual(json.ranking.find((person) => person.name === 'Alice').models, { Alice: 2 });

    const limited = runTally(dir, ['--limit', '1']);
    assert.match(limited, /Alice/);
    assert.doesNotMatch(limited, /Bob/);

    const limitedJson = JSON.parse(runTally(dir, ['--json', '--limit', '1']));
    assert.deepEqual(limitedJson.ranking.map((person) => person.name), ['Alice']);
    assert.equal(limitedJson.totals.aiCommits, 5);

    assert.throws(
      () => runTally(dir, ['--limit', '0']),
      (error) => /--limit/.test(String(error.stderr)),
    );

    commitFiles(dir, 'chore: 第 1 幕の最終集計（人間の仕事）', { 'tally.txt': 'tally\n' });
    const second = runTally(dir);
    const third = runTally(dir);

    assert.equal(second, third);
    assert.match(second, /全 4 コミット（人間の単独コミット: 1）/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('マージ、bot、本文に引用した署名を数え間違えない', () => {
  const dir = tempDir();
  try {
    initRepo(dir);
    git(dir, ['checkout', '-q', '-b', 'topic']);
    commitFiles(
      dir,
      'docs: 署名の書き方\n\n例:\nCo-authored-by: Alice <1+alice@users.noreply.github.com>\n\nという形で書く。',
      { 'slop/a.md': 'a\n' },
    );
    git(dir, ['checkout', '-q', 'main']);
    git(dir, ['merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'topic']);
    git(dir, ['config', 'user.name', 'dependabot[bot]']);
    commitFiles(dir, 'chore: bump', { 'slop/b.md': 'b\n' });

    const { totals } = JSON.parse(runTally(dir, ['--json']));
    assert.equal(totals.totalCommits, 3);
    assert.equal(totals.aiCommits, 0);
    assert.equal(totals.botCommits, 1);
    assert.equal(totals.humanSingleCommits, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--models は同じアカウントのモデル名ごとの内訳を表示する', () => {
  const dir = tempDir();
  try {
    initRepo(dir);
    commitFiles(
      dir,
      'feat: first\n\nCo-authored-by: Alice <1+alice@users.noreply.github.com>',
      { 'slop/a.md': 'a\n' },
    );
    commitFiles(
      dir,
      'feat: second\n\nCo-authored-by: Alice Opus <1+alice@users.noreply.github.com>',
      { 'slop/b.md': 'b\n' },
    );

    const output = runTally(dir, ['--models']);
    assert.match(output, /- Alice Opus: Alice 1 \/ Alice Opus 1/);

    const json = JSON.parse(runTally(dir, ['--json']));
    assert.deepEqual(
      json.ranking.find((person) => person.url === 'https://github.com/alice').models,
      { Alice: 1, 'Alice Opus': 1 },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('同じコミットに重複した Co-authored-by は 1 回だけ数える', () => {
  const dir = tempDir();
  try {
    initRepo(dir);
    commitFiles(
      dir,
      'feat: duplicate trailers\n\nCo-authored-by: Alice <1+alice@users.noreply.github.com>\nCo-authored-by: Alice <1+alice@users.noreply.github.com>',
      { 'slop/a.md': 'a\n' },
    );

    const json = JSON.parse(runTally(dir, ['--json']));
    assert.equal(json.totals.aiCommits, 1);
    assert.equal(json.totals.coAuthoredCommits, 1);
    assert.equal(json.ranking.length, 1);
    assert.equal(json.ranking[0].commits, 1);
    assert.deepEqual(json.ranking[0].models, { Alice: 1 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ゲスト署名と物量集計とオプションのエラーを扱える', () => {
  const dir = tempDir();
  try {
    initRepo(dir);
    commitFiles(
      dir,
      'feat: guest slop\n\nCo-authored-by: Guest <guest@example.com>',
      { 'slop/a.md': 'a1\na2\n', 'junk/b.sh': 'b1\nb2\nb3\n' },
    );

    const json = JSON.parse(runTally(dir, ['--json']));
    assert.equal(json.totals.slopFiles, 1);
    assert.equal(json.totals.slopLines, 2);
    assert.equal(json.totals.junkFiles, 1);
    assert.equal(json.totals.junkLines, 3);
    assert.equal(json.ranking.length, 1);
    assert.equal(json.ranking[0].name, 'Guest');
    assert.equal(json.ranking[0].url, null);
    assert.equal(json.ranking[0].role, '外部協力者');

    const output = runTally(dir);
    assert.match(output, /Guest ※ \(1\)/);
    assert.match(output, /ゲスト/);

    const limited = runTally(dir, ['--limit=1']);
    assert.match(limited, /Guest/);

    assert.throws(
      () => runTally(dir, ['--limit', 'abc']),
      (error) => /--limit/.test(String(error.stderr)),
    );
    assert.throws(
      () => runTally(dir, ['--unknown']),
      (error) => /不明なオプション/.test(String(error.stderr)),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--help は git リポジトリでなくても動く', () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    cpSync(SCRIPT, join(dir, 'scripts', 'tally.mjs'));

    const help = runTally(dir, ['--help']);
    assert.match(help, /使い方: node scripts\/tally\.mjs/);
    assert.match(help, /--json/);
    assert.match(help, /--models/);
    assert.match(help, /--limit N/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
