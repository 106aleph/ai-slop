// PR の差分から、足された行だけを取り出す。

/**
 * GitHub の API が返す patch を読む。
 * ``` の中かどうかは、差分に見えている範囲でわかるだけ。全文があれば、そちらで決める。
 * @param {string} patch
 * @param {string} [whole] 新しいほうの全文
 */
export function addedLines(patch, whole) {
  const code = whole === undefined ? undefined : codeLines(whole.split('\n'));
  /** @type {{ line: number, text: string, code: boolean }[]} */
  const added = [];
  let line = 0;
  let inside = false;
  for (const row of patch.split('\n')) {
    const head = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (head) {
      line = Number(head[1]);
      inside = false;
      continue;
    }
    if (row.startsWith('-') || row.startsWith('\\')) continue;
    const text = row.slice(1).replace(/\r$/, '');
    const fence = /^\s*(```|~~~)/.test(text);
    if (row.startsWith('+')) added.push({ line, text, code: code ? code.has(line) : inside || fence });
    if (fence) inside = !inside;
    line++;
  }
  return added;
}

/** ``` で囲まれた行の番号。@param {string[]} lines */
function codeLines(lines) {
  const found = new Set();
  let open = '';
  lines.forEach((text, i) => {
    const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(text);
    if (open) {
      found.add(i + 1);
      if (fence && fence[1]?.[0] === open[0] && fence[1].length >= open.length && !fence[2]?.trim()) open = '';
    } else if (fence) {
      found.add(i + 1);
      open = fence[1] ?? '';
    }
  });
  return found;
}

/** `**` と `*` と `?` が使える、ファイル名の決まり。後ろに書いたものが勝つ。@param {string} text */
export function matcher(text) {
  const list = text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const not = line.startsWith('!');
    const body = (not ? line.slice(1) : line).replace(/\*\*\/|\*\*|\*|\?|[\\^$.+()[\]{}|]/g, (part) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[part] ?? `\\${part}`);
    return { not, pattern: new RegExp(`^${body}$`, 'u') };
  });
  return (/** @type {string} */ path) => list.reduce((ok, { not, pattern }) => (pattern.test(path) ? !not : ok), false);
}
