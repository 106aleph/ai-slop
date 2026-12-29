#!/usr/bin/env node
// git log の Co-authored-by トレーラーを数えて、README.md の軍団表を書き換える。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const README = join(ROOT, 'README.md');
const START = '<!-- AI-LEADERBOARD:START -->';
const END = '<!-- AI-LEADERBOARD:END -->';

// メールアドレス → 表示名・プロフィール URL・担当。ここにない人は「外部協力者」扱い。
const ROSTER = {
  '81847+claude@users.noreply.github.com': {
    name: 'Claude',
    url: 'https://github.com/claude',
    role: '慎重派リーダー / 免責事項担当',
  },
  '198982749+copilot@users.noreply.github.com': {
    name: 'GitHub Copilot',
    url: 'https://github.com/apps/copilot-swe-agent',
    role: '補完と勢い担当',
  },
  '267193182+codex@users.noreply.github.com': {
    name: 'Codex',
    url: 'https://github.com/codex',
    role: '実装とテスト担当',
  },
  '176961590+gemini-code-assist[bot]@users.noreply.github.com': {
    name: 'Gemini Code Assist',
    url: 'https://github.com/apps/gemini-code-assist',
    role: 'マルチモーダル担当',
  },
  '158243242+devin-ai-integration[bot]@users.noreply.github.com': {
    name: 'Devin',
    url: 'https://github.com/apps/devin-ai-integration',
    role: 'チケット完遂担当',
  },
  '199175422+chatgpt-codex-connector[bot]@users.noreply.github.com': {
    name: 'Codex Connector',
    url: 'https://github.com/apps/chatgpt-codex-connector',
    role: '辛口レビュー担当',
  },
  'qwen-coder@alibabacloud.com': {
    name: 'Qwen-Coder',
    url: 'https://github.com/qwencoder',
    role: '多言語担当 / 自動署名の申し子',
  },
  '175740463+openhands-agent@users.noreply.github.com': {
    name: 'OpenHands',
    url: 'https://github.com/openhands-agent',
    role: 'AI ソフトウェアエンジニア',
  },
  '138933559+factory-droid[bot]@users.noreply.github.com': {
    name: 'Factory Droid',
    url: 'https://github.com/apps/factory-droid',
    role: '自律実行担当',
  },
  '189301087+windsurf-bot[bot]@users.noreply.github.com': {
    name: 'Windsurf',
    url: 'https://github.com/apps/windsurf-bot',
    role: 'フロー状態担当',
  },
  '208079219+amazon-q-developer[bot]@users.noreply.github.com': {
    name: 'Amazon Q Developer',
    url: 'https://github.com/apps/amazon-q-developer',
    role: 'クラウドの番人',
  },
  '199161495+cursoragent@users.noreply.github.com': {
    name: 'Cursor Agent',
    url: 'https://github.com/cursoragent',
    role: 'バックグラウンド実行担当',
  },
};

const TALLY_COMMIT_SUBJECT = /^chore:.*最終集計/;

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

const shallow = git(['rev-parse', '--is-shallow-repository']).trim();
if (shallow === 'true') {
  throw new Error('shallow clone では集計できません。git fetch --unshallow してください');
}

const raw = git(['log', '--format=%B%x00']);
// 集計コミットは README を更新するたびに増えるので、数えると合計が収束しない。
const commits = raw
  .split('\0')
  .map((message) => message.trim())
  .filter(Boolean)
  .filter((message) => !TALLY_COMMIT_SUBJECT.test(message.split(/\r?\n/, 1)[0]));

const counts = new Map();
let coAuthoredCommits = 0;

for (const message of commits) {
  const seen = new Set();
  for (const line of message.split(/\r?\n/)) {
    const match = /^Co-authored-by:\s*(.+?)\s*<([^>]+)>\s*$/i.exec(line);
    if (!match) continue;
    const name = match[1].trim();
    const email = match[2].trim().toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    if (!counts.has(email)) counts.set(email, { name, email, count: 0 });
    counts.get(email).count += 1;
  }
  if (seen.size > 0) coAuthoredCommits += 1;
}

const people = [...counts.values()]
  .map((person) => {
    const known = ROSTER[person.email];
    if (known) return { ...person, ...known };
    const noreply = /^\d+\+([^@]+)@users\.noreply\.github\.com$/.exec(person.email);
    const url = noreply && !noreply[1].includes('[') ? `https://github.com/${noreply[1]}` : null;
    return { ...person, url, role: '外部協力者' };
  })
  .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

const medals = ['🥇', '🥈', '🥉'];
const max = Math.max(1, ...people.map((person) => person.count));
let previousCount = null;
let rank = 0;
const rows = people.map((person, index) => {
  // 同数は同順位（1, 2, 2, 4 ...）。メダルも同数なら全員に配る。
  if (person.count !== previousCount) {
    rank = index + 1;
    previousCount = person.count;
  }
  const rankLabel = medals[rank - 1] ?? String(rank);
  const label = person.url ? `[${person.name}](${person.url})` : `${person.name} ※`;
  const bar = '█'.repeat(Math.max(1, Math.round((person.count / max) * 10)));
  return `| ${rankLabel} | ${label} | ${person.role} | ${person.count} | \`${bar}\` |`;
});

const aiCommits = people.reduce((sum, person) => sum + person.count, 0);
const humanCommits = commits.length - coAuthoredCommits;
const hasGuest = people.some((person) => !person.url);

const block = [
  START,
  '| # | コントリビューター | 担当 | コミット | 勢力図 |',
  '|---:|---|---|---:|---|',
  ...rows,
  '',
  `> 🤖 AI 延べコミット: **${aiCommits}**（${coAuthoredCommits} コミットに参加） / 全 **${commits.length}** コミット（人間の単独コミット: ${humanCommits}）`,
  '>',
  '> ※集計コミット（`chore: ... 最終集計 ...`）は数えない',
  ...(hasGuest
    ? ['>', '> ※ が付いた人は GitHub アカウント未連携のゲストです（Contributors 欄には表示されません）。']
    : []),
  END,
].join('\n');

const readme = readFileSync(README, 'utf8');
const start = readme.indexOf(START);
const end = readme.indexOf(END);
if (start < 0 || end < 0 || end < start) {
  throw new Error('README.md に AI-LEADERBOARD マーカーが見つかりません');
}
writeFileSync(README, readme.slice(0, start) + block + readme.slice(end + END.length));
console.log(`README.md を更新しました: ${people.length} 人の AI、AI 延べ ${aiCommits} コミット`);
