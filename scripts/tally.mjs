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

// マージコミットは中身がないので数えない。署名は、本文中の引用と間違えないよう末尾のトレーラーだけを読む。
const raw = git(['log', '--no-merges', '--format=%an%x1f%s%x1f%(trailers:key=Co-authored-by,unfold)%x00']);
// 集計しただけのコミットは成果物ではないので数えない。
const commits = raw
  .split('\0')
  .map((record) => record.replace(/^\n/, ''))
  .filter(Boolean)
  .map((record) => {
    const [author, subject, trailers] = record.split('\x1f');
    return { author, subject, trailers };
  })
  .filter(({ subject }) => !TALLY_COMMIT_SUBJECT.test(subject));

const counts = new Map();
let coAuthoredCommits = 0;
let botCommits = 0;

for (const { author, trailers } of commits) {
  const seen = new Set();
  for (const line of trailers.split(/\r?\n/)) {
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
  else if (author.endsWith('[bot]')) botCommits += 1;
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
const humanCommits = commits.length - coAuthoredCommits - botCommits;
const hasGuest = people.some((person) => !person.url);
const note = [
  `AI 延べ ${aiCommits} コミット / 全 ${commits.length} コミット（人間の単独コミット: ${humanCommits}）`,
  ...(hasGuest ? ['※ は GitHub アカウント未連携のゲスト'] : []),
  '集計コミットとマージコミットは除外',
].join('。');

if (options.json) {
  const slop = measureDir('slop');
  const junk = measureDir('junk');
  console.log(
    JSON.stringify(
      {
        ranking: people.slice(0, options.limit).map((person) => ({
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
          botCommits,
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
  console.log(`${note}。`);
}
