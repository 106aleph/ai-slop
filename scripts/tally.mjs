#!/usr/bin/env node
// git log の Co-authored-by トレーラーを数えて、軍団の集計を標準出力に出す。
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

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
  '161369871+google-labs-jules[bot]@users.noreply.github.com': {
    name: 'Jules',
    url: 'https://github.com/apps/google-labs-jules',
    role: '非同期タスク担当',
  },
  '158243242+devin-ai-integration[bot]@users.noreply.github.com': {
    name: 'Devin',
    url: 'https://github.com/apps/devin-ai-integration',
    role: 'チケット完遂担当',
  },
  '206951365+cursor[bot]@users.noreply.github.com': {
    name: 'Cursor',
    url: 'https://github.com/apps/cursor',
    role: 'Tab 連打担当',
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
  '317908118+kimi-agent-bot@users.noreply.github.com': {
    name: 'Kimi Agent',
    url: 'https://github.com/kimi-agent-bot',
    role: '長文コンテキスト担当',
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
  '136622811+coderabbitai[bot]@users.noreply.github.com': {
    name: 'CodeRabbit',
    url: 'https://github.com/apps/coderabbitai',
    role: 'レビュー兎担当',
  },
  '65095814+ellipsis-dev[bot]@users.noreply.github.com': {
    name: 'Ellipsis',
    url: 'https://github.com/apps/ellipsis-dev',
    role: 'コードレビュー担当',
  },
  '219766164+opencode-agent[bot]@users.noreply.github.com': {
    name: 'OpenCode',
    url: 'https://github.com/apps/opencode-agent',
    role: '実行環境 / 黒子担当',
  },
  '205137888+cline[bot]@users.noreply.github.com': {
    name: 'Cline',
    url: 'https://github.com/apps/cline',
    role: '計画と MCP 担当',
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
  '252723353+kiro-cli[bot]@users.noreply.github.com': {
    name: 'Kiro',
    url: 'https://github.com/apps/kiro-cli',
    role: '仕様駆動担当',
  },
  '220155983+jetbrains-ai[bot]@users.noreply.github.com': {
    name: 'JetBrains AI',
    url: 'https://github.com/apps/jetbrains-ai',
    role: 'IDE 統合担当',
  },
  '201248094+sourcegraph-cody[bot]@users.noreply.github.com': {
    name: 'Sourcegraph Cody',
    url: 'https://github.com/apps/sourcegraph-cody',
    role: 'コード検索の老兵',
  },
  '230936708+continue[bot]@users.noreply.github.com': {
    name: 'Continue.dev',
    url: 'https://github.com/apps/continue',
    role: '持ち込みモデル担当',
  },
  '165735046+greptile-apps[bot]@users.noreply.github.com': {
    name: 'Greptile',
    url: 'https://github.com/apps/greptile-apps',
    role: '爬虫類レビュアー',
  },
  '151058649+qodo-merge-pro[bot]@users.noreply.github.com': {
    name: 'Qodo Code Review',
    url: 'https://github.com/apps/qodo-code-review',
    role: 'PR 要約担当',
  },
  '209825114+claude[bot]@users.noreply.github.com': {
    name: 'Claude on GitHub',
    url: 'https://github.com/apps/claude',
    role: 'Claude の GitHub 出張所',
  },
  '167198135+copilot[bot]@users.noreply.github.com': {
    name: 'GitHub Copilot Chat',
    url: 'https://github.com/apps/copilot',
    role: 'チャット補完担当',
  },
  '199161495+cursoragent@users.noreply.github.com': {
    name: 'Cursor Agent',
    url: 'https://github.com/cursoragent',
    role: 'バックグラウンド実行担当',
  },
  // GitHub アカウント未連携のゲスト（Contributors 欄には出ない）
  'noreply@x.ai': {
    name: 'Grok',
    url: null,
    role: '皮肉・時事ネタ担当',
  },
  'noreply@deepseek.com': {
    name: 'DeepSeek',
    url: null,
    role: '現場監督',
  },
};

const TALLY_COMMIT_SUBJECT = /^chore:.*最終集計/;

const USAGE = `使い方: node scripts/tally.mjs [options]

git log の Co-authored-by: を集計して、軍団の一覧を表示します。

オプション:
  --json          集計結果を JSON で出力する
  --models        アカウントごとのモデル名（表示名）の内訳も表示する
  --limit N       上位 N 人だけ表示する
  -h, --help      このヘルプを表示する
`;

function fail(message) {
  throw new Error(message);
}

function parseOptions(argv) {
  const options = { json: false, models: false, limit: Infinity, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--models') {
      options.models = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--limit' || arg.startsWith('--limit=')) {
      const rawValue = arg === '--limit' ? argv[++i] : arg.slice('--limit='.length);
      const value = Number(rawValue);
      if (!Number.isInteger(value) || value < 1) {
        fail('--limit には 1 以上の整数を指定してください');
      }
      options.limit = value;
    } else {
      fail(`不明なオプションです: ${arg}（--help を参照してください）`);
    }
  }
  return options;
}

const options = parseOptions(process.argv.slice(2));
if (options.help) {
  console.log(USAGE.trimEnd());
  process.exit(0);
}

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

function measureDir(relativePath) {
  let files = 0;
  let lines = 0;
  try {
    for (const name of readdirSync(join(ROOT, relativePath))) {
      const full = join(ROOT, relativePath, name);
      if (!statSync(full).isFile()) continue;
      const text = readFileSync(full, 'utf8');
      files += 1;
      lines += text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
    }
  } catch {
    // ディレクトリがなくても集計は続行する（テスト用の一時リポジトリなど）
  }
  return { files, lines };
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
    if (!counts.has(email)) counts.set(email, { name, email, count: 0, models: new Map() });
    const person = counts.get(email);
    person.count += 1;
    person.models.set(name, (person.models.get(name) ?? 0) + 1);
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
let previousCount = null;
let rank = 0;
const entries = people.map((person, index) => {
  // 同数は同順位（1, 2, 2, 4 ...）。メダルも同数なら全員に配る。
  if (person.count !== previousCount) {
    rank = index + 1;
    previousCount = person.count;
  }
  const medal = medals[rank - 1] ? `${medals[rank - 1]} ` : '';
  const label = person.url ? `[${person.name}](${person.url})` : `${person.name} ※`;
  return `${medal}${label} (${person.count})`;
});

const aiCommits = people.reduce((sum, person) => sum + person.count, 0);
const humanCommits = commits.length - coAuthoredCommits;
const hasGuest = people.some((person) => !person.url);
const note = [
  `AI 延べ ${aiCommits} コミット / 全 ${commits.length} コミット（人間の単独コミット: ${humanCommits}）`,
  ...(hasGuest ? ['※ は GitHub アカウント未連携のゲスト'] : []),
  '集計コミットは除外',
].join('。');

if (options.json) {
  const slop = measureDir('slop');
  const junk = measureDir('junk');
  console.log(
    JSON.stringify(
      {
        ranking: people.map((person) => ({
          name: person.name,
          url: person.url,
          role: person.role,
          commits: person.count,
          models: Object.fromEntries(
            [...person.models.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
          ),
        })),
        totals: {
          aiCommits,
          coAuthoredCommits,
          totalCommits: commits.length,
          humanSingleCommits: humanCommits,
          slopFiles: slop.files,
          slopLines: slop.lines,
          junkFiles: junk.files,
          junkLines: junk.lines,
        },
      },
      null,
      2,
    ),
  );
} else {
  console.log(entries.slice(0, options.limit).join(' · '));
  console.log('');
  if (options.models) {
    for (const person of people.slice(0, options.limit)) {
      const models = [...person.models.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([name, count]) => `${name} ${count}`)
        .join(' / ');
      console.log(`- ${person.name}: ${models}`);
    }
    console.log('');
  }
  console.log(`<sub>${note}。</sub>`);
}
