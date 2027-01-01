// 落下記録を探す文。ページと、端末の scripts/failures.mjs が、同じものを使う。
export interface Failure { job: number; run: number; at: string; workflow: string; name: string; step: string; kind: string; reason: string; log: string; branch: string; sha: string; title: string; event: string; url: string; fixed_at: string | null; fixed_sha: string | null; fixed_title: string | null }

/** 落ちたのではなく、人が自分で止めたもの */
export const STOPPED = '自分で止めた';

/** 3 文字からは索引（trigram）で探し、短い言葉は 1 行ずつ見る */
export function query(text: string, kind = ''): { sql: string; values: string[] } {
  const words = text.normalize('NFKC').split(/\s+/).filter(Boolean);
  const long = words.filter((word) => [...word].length > 2);
  const where: string[] = [];
  const values: string[] = [];
  if (long.length) { where.push('job IN (SELECT rowid FROM words WHERE words MATCH ?)'); values.push(long.map((word) => `"${word.replaceAll('"', '""')}"`).join(' AND ')); }
  for (const word of words.filter((one) => [...one].length < 3)) { where.push("instr(lower(reason || char(10) || title || char(10) || step || char(10) || workflow || char(10) || log), lower(?))"); values.push(word); }
  if (kind) { where.push('kind = ?'); values.push(kind); }
  return { sql: `SELECT * FROM failures${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY at DESC`, values };
}

const two = (n: number) => String(n).padStart(2, '0');
/** 皇紀の日付。日本の時間 */
export function day(at: string): string {
  const local = new Date(Date.parse(at) + 9 * 3600e3);
  return `皇紀 ${local.getUTCFullYear() + 660} 年 ${local.getUTCMonth() + 1} 月 ${local.getUTCDate()} 日 ${local.getUTCHours()}:${two(local.getUTCMinutes())}`;
}
/** 落ちてから直るまで */
export function took(from: string, to: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60e3));
  return minutes < 60 ? `${minutes} 分` : minutes < 2880 ? `${Math.round(minutes / 60)} 時間` : `${Math.round(minutes / 1440)} 日`;
}
