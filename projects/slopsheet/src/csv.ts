/** CSV（や、表計算から写した TSV）を読む */
export function readCsv(text: string, by = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  const source = text.replace(/^\ufeff/, '');
  while (at <= source.length) {
    let cell = '';
    if (source[at] === '"') {
      at++;
      for (; at < source.length; at++) {
        if (source[at] === '"') {
          if (source[at + 1] !== '"') break;
          at++;
        }
        cell += source[at];
      }
      at++;
    }
    while (at < source.length && source[at] !== by && source[at] !== '\n' && source[at] !== '\r') cell += source[at++];
    row.push(cell);
    if (source[at] === by) {
      at++;
      continue;
    }
    rows.push(row);
    row = [];
    at += source[at] === '\r' && source[at + 1] === '\n' ? 2 : 1;
  }
  // 最後の改行の後ろは、行ではない
  if (rows.length > 1 && rows.at(-1)!.length === 1 && rows.at(-1)![0] === '') rows.pop();
  return rows;
}

export function writeCsv(rows: string[][], by = ','): string {
  return rows.map((row) => row.map((cell) => (/["\n\r]/.test(cell) || cell.includes(by) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(by)).join('\n');
}
