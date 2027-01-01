import { verdict } from './rules.mjs';

/** 自分が書いたコメントを、次に見つけるための印 */
export const MARK = '<!-- slop-action -->';

/** @typedef {{ path: string, hits: import('./rules.mjs').Hit[] }} Found */

// 文章の中身を、コメントの書き方として読ませない。@ で人を呼ばない
const safe = (/** @type {string} */ text) => text.replace(/[\\`*_[\]<>|~#&]/g, '\\$&').replace(/@/g, '@\u200b');
const bar = (/** @type {number} */ points) => '█'.repeat(Math.round(points / 10)) + '░'.repeat(10 - Math.round(points / 10));

/**
 * @param {{ files: Found[], points: number, letters: number, url?: string, most?: number }} result
 */
export function report({ files, points, letters, url, most = 30 }) {
  const all = files.flatMap(({ path, hits }) => hits.map((hit) => ({ path, ...hit })));
  const head = [MARK, `### ${bar(points)} ${points} 点`, '', `${verdict(points)}。（足された ${letters} 文字の中に ${all.length} か所）`];
  if (!all.length) return head.join('\n');
  const rows = all.slice(0, most).map(({ path, line, word, reason }) => {
    const place = `${safe(path)}:${line}`;
    return `| ${url ? `[${place}](${url}/${path.split('/').map(encodeURIComponent).join('/')}#L${line})` : place} | ${safe(word)} | ${safe(reason)} |`;
  });
  const more = all.length > most ? ['', `ほかに ${all.length - most} か所あります。`] : [];
  return [...head, '', '| 場所 | 言葉 | ひとこと |', '|---|---|---|', ...rows, ...more, '', '点数は、言葉を数えただけです。中身が正しいかどうかは見ていません。'].join('\n');
}

const data = (/** @type {string} */ text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const property = (/** @type {string} */ text) => data(text).replaceAll(':', '%3A').replaceAll(',', '%2C');
/** 差分の横に出る印。@param {string} path @param {import('./rules.mjs').Hit} hit */
export const annotation = (path, { line, column, word, reason }) => `::notice file=${property(path)},line=${line},col=${column},title=${property('スロップ')}::${data(`「${word}」。${reason}。`)}`;
