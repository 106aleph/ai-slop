import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), 'lines.mjs');

test('行数のグラフは、増えた行と減った行とマージを正しく数える', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-slop-lines-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
      cwd: dir,
      stdio: 'pipe',
    });
  const commit = (name, lines) => {
    writeFileSync(join(dir, name), 'スロップ\n'.repeat(lines));
    git('add', '-A');
    git('commit', '-q', '-m', name);
  };
  const draw = () => execFileSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    commit('a.md', 1500);
    assert.match(draw(), / 1,500 lines in 1 commit on main, /);
    git('checkout', '-q', '-b', 'topic');
    mkdirSync(join(dir, 'docs'));
    commit('docs/日本語.md', 200);
    git('checkout', '-q', 'main');
    commit('a.md', 1000);
    git('merge', '-q', '--no-ff', '-m', 'merge', 'topic');
    const svg = draw();
    assert.match(svg, / 1,200 lines in 4 commits on main, /);
    assert.match(svg, / 1,700 added, 500 removed\./);
    assert.match(svg, /docs 200, other 1,000</);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
    assert.doesNotMatch(svg, /<(mask|clipPath|filter)|(mask|clip-path|filter)=/, 'iPad でたまに効かず、塗りつぶされる');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
