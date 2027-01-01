// 日本語の命令を、CPU の読む数にする
const SHELVES = '甲乙丙丁戊己庚辛';
const SUMS = ['足す', '引く', 'かつ', 'または', '違い', '左へ', '右へ', '小さい'];
/** 書き方。棚 = 甲から辛、数 = 0 から 255、所 = 札の名前 */
const ORDERS = {
  入れる: [1, '棚', '数'], 足す数: [2, '棚', '数'], 残す: [3, '棚', '数'], 読む: [4, '棚', '棚', 'ずれ'], 書く: [5, '棚', '棚', 'ずれ'],
  飛ぶ: [6, '所'], 零なら: [7, '棚', '所'], 零でなければ: [8, '棚', '所'], 呼ぶ: [9, '棚', '所'], 帰る: [10, '棚'], ボタン: [11, '棚'], 見せる: [12, '棚'], あきらめる: [15],
};
export class Mistake extends Error { constructor(line, text) { super(text); this.line = line; } }

export function assemble(text) {
  const marks = new Map(), lines = [], ram = new Uint8Array(256), named = new Map();
  const number = (word, line, most = 255) => {
    const value = named.get(word) ?? (/^-?\d+$/.test(word) ? Number(word) : /^0x[\da-f]+$/i.test(word) ? Number(word) : /^0b[01]+$/.test(word) ? parseInt(word.slice(2), 2) : NaN);
    if (!(value >= -128 && value <= most)) throw new Mistake(line, `「${word}」は、0 から ${most} までの数にしてください`);
    return value & 255;
  };
  for (const [i, raw] of text.normalize('NFKC').split('\n').entries()) {
    const words = raw.replace(/#.*/, '').replace(/[、,]/g, ' ').trim().split(/\s+/).filter(Boolean), line = i + 1;
    if (!words.length) continue;
    if (/:$/.test(words[0])) { const mark = words.shift().slice(0, -1); if (!mark || marks.has(mark)) throw new Mistake(line, `札「${mark}」が、2 つあります`); marks.set(mark, lines.length); if (!words.length) continue; }
    if (words[0] === '名前') { if (words.length !== 3) throw new Mistake(line, '「名前 速さ 3」のように書いてください'); named.set(words[1], number(words[2], line)); continue; }
    if (words[0] === 'データ') { let at = number(words[1] ?? '', line); for (const word of words.slice(2)) { if (at > 255) throw new Mistake(line, 'メモリーの終わりを過ぎました'); ram[at++] = number(word, line); } continue; }
    lines.push({ words, line });
    if (lines.length > 256) throw new Mistake(line, '命令は 256 個までです');
  }
  const from = [];
  const rom = lines.map(({ words: [name, ...given], line }) => {
    from.push(line);
    const shelf = (word) => { const at = word?.length === 1 ? SHELVES.indexOf(word) : -1; if (at < 0) throw new Mistake(line, `「${word ?? ''}」は、棚の名前ではありません（${SHELVES}）`); return at; };
    const sum = SUMS.indexOf(name);
    const known = Object.hasOwn(ORDERS, name);
    const wanted = sum >= 0 ? 3 : known ? ORDERS[name].length - 1 : -1;
    if (wanted < 0) throw new Mistake(line, `「${name}」という命令は、知りません`);
    if (known && ORDERS[name].at(-1) === 'ずれ' && given.length === wanted - 1) given.push('0');
    if (given.length !== wanted) throw new Mistake(line, `「${name}」のあとには、${wanted} つ書いてください`);
    if (sum >= 0) return shelf(given[0]) << 9 | shelf(given[1]) << 6 | shelf(given[2]) << 3 | sum;
    const [op, ...kinds] = ORDERS[name];
    return kinds.reduce((code, kind, i) => {
      if (kind === '棚') return code | shelf(given[i]) << (i ? 6 : 9);
      if (kind === 'ずれ') return code | number(given[i], line, 63) & 63;
      if (kind === '数') return code | number(given[i], line);
      const at = marks.get(given[i]);
      if (at === undefined) throw new Mistake(line, `「${given[i]}」という札が、どこにもありません`);
      return code | at;
    }, op << 12);
  });
  return { rom: Uint16Array.from(rom), ram, from };
}

/** 数から、命令に戻す */
export function explain(code) {
  const op = code >> 12, [x, y, z] = [9, 6, 3].map((at) => SHELVES[code >> at & 7]);
  if (!op) return `${SUMS[code & 7]} ${x} ${y} ${z}`;
  const [name, [, ...kinds]] = Object.entries(ORDERS).find(([, [one]]) => one === op) ?? ['何もしない', [op]];
  return [name, ...kinds.map((kind, i) => kind === '棚' ? i ? y : x : kind === 'ずれ' ? code & 63 : kind === '所' ? `${code & 255} 番` : code & 255)].join(' ');
}
