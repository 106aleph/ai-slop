import { verdict } from './rules.mjs';

/** 自分が書いたコメントを、次に見つけるための印 */
export const MARK = '<!-- slop-action -->';

/** @typedef {{ path: string, about?: boolean, hits: import('./rules.mjs').Hit[] }} Found */

/** 前の点数を、コメントの見えないところに書いておく */
const memory = /<!-- (\d+) 点、前は (\d+|なし) -->/;

/** 前のコメントから、比べる相手の点数を読む。点数が同じなら、その前のものと比べ続ける。@param {string | undefined} old @param {number} points */
export function before(old, points) {
  const [, last, earlier] = memory.exec(old ?? '') ?? [];
  if (last === undefined) return undefined;
  if (Number(last) !== points) return Number(last);
  return earlier === 'なし' ? undefined : Number(earlier);
}

// 文章の中身を、コメントの書き方として読ませない。@ で人を呼ばない
const safe = (/** @type {string} */ text) => text.replace(/[\\`*_[\]<>|~#&]/g, '\\$&').replace(/@/g, '@\u200b');
const bar = (/** @type {number} */ points) => '█'.repeat(Math.round(points / 10)) + '░'.repeat(10 - Math.round(points / 10));

/**
 * @param {{ files: Found[], points: number, letters: number, url?: string, most?: number, last?: number | undefined }} result
 */
export function report({ files, points, letters, url, most = 30, last }) {
  const all = files.flatMap(({ path, about, hits }) => hits.map((hit) => ({ path, about, ...hit })));
  const change = last === undefined ? '' : last > points ? `（前は ${last} 点。よくなりました）` : `（前は ${last} 点。育っています）`;
  const head = [MARK, `<!-- ${points} 点、前は ${last ?? 'なし'} -->`, `### ${bar(points)} ${points} 点${change}`, '', `${verdict(points)}。（足された ${letters} 文字の中に ${all.length} か所）`];
  if (!all.length) return head.join('\n');
  const rows = all.slice(0, most).map(({ path, about, line, word, reason }) => {
    const place = about ? safe(path) : `${safe(path)}:${line}`;
    return `| ${url && !about ? `[${place}](${url}/${path.split('/').map(encodeURIComponent).join('/')}#L${line})` : place} | ${safe(word)} | ${safe(reason)} |`;
  });
  const more = all.length > most ? ['', `ほかに ${all.length - most} か所あります。`] : [];
  return [...head, '', '| 場所 | 言葉 | ひとこと |', '|---|---|---|', ...rows, ...more, '', '点数は、言葉を数えただけです。中身が正しいかどうかは見ていません。'].join('\n');
}

/** 押せば直る提案。中身に ``` があっても、外へ出ないように囲む。@param {string} text */
export function suggestion(text) {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return `${MARK}\n${text ? 'なくても、意味は変わりません。' : 'この行は、なくても困りません。'}\n${fence}suggestion\n${text}${text ? '\n' : ''}${fence}`;
}

const data = (/** @type {string} */ text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const property = (/** @type {string} */ text) => data(text).replaceAll(':', '%3A').replaceAll(',', '%2C');
/** 差分の横に出る印。@param {string} path @param {import('./rules.mjs').Hit} hit */
export const annotation = (path, { line, column, word, reason }) => `::notice file=${property(path)},line=${line},col=${column},title=${property('スロップ')}::${data(`「${word}」。${reason}。`)}`;
