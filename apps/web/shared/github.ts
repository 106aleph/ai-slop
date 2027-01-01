// GitHub に置いてあるものを、そのまま読む。作り置きしないので、いつでも最新になる。
export const REPO = 'https://github.com/106aleph/ai-slop';
const TREE = 'https://api.github.com/repos/106aleph/ai-slop/git/trees/main?recursive=1';
const RAW = 'https://raw.githubusercontent.com/106aleph/ai-slop/main/';

export interface RepoFile { path: string; size: number }

const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');
export const linkTo = (path: string, line?: number) => `${REPO}/blob/main/${encode(path)}${line ? `?plain=1#L${line}` : ''}`;

export async function listFiles(): Promise<RepoFile[]> {
  const response = await fetch(TREE);
  if (response.status === 403 || response.status === 429) throw new Error('GitHub に聞きすぎました。1 時間ほど待ってから、もう一度開いてください。');
  if (!response.ok) throw new Error(`GitHub からファイルの一覧をもらえませんでした（${response.status}）。`);
  const { tree } = await response.json() as { tree: { path: string; type: string; size?: number }[] };
  return tree.filter(({ type }) => type === 'blob').map(({ path, size }) => ({ path, size: size ?? 0 }));
}

export async function readText(path: string): Promise<string> {
  const response = await fetch(RAW + encode(path));
  if (!response.ok) throw new Error(`${path} を読めませんでした（${response.status}）。`);
  return response.text();
}

export interface Commit { sha: string; title: string; date: string }

/** 新しいほうから pages × 100 件を読んで、古い順に並べる */
export async function listCommits(pages: number): Promise<Commit[]> {
  const found = await Promise.all(Array.from({ length: pages }, async (_, i) => {
    const response = await fetch(`https://api.github.com/repos/106aleph/ai-slop/commits?sha=main&per_page=100&page=${i + 1}`);
    if (response.status === 403 || response.status === 429) throw new Error('GitHub に聞きすぎました。1 時間ほど待ってから、もう一度開いてください。');
    if (!response.ok) throw new Error(`GitHub からコミットをもらえませんでした（${response.status}）。`);
    return await response.json() as { sha: string; commit: { message: string; author: { date: string } | null } }[];
  }));
  return found.flat().map(({ sha, commit }) => ({ sha, title: commit.message.split('\n')[0]!, date: commit.author?.date ?? '' })).reverse();
}
