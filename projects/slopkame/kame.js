// kame.wasm に文をわたして、かいた線を受けとる。画面、端末、テストで同じものを使う
const WHY = {
  1: (word) => `「${word}」という言葉は、まだありません`,
  2: (word) => `「${word}」が、閉じていません`,
  3: (word) => `「${word}」に合う始まりが、ありません`,
  4: (word) => `「${word}」は、新しい言葉の名前にできません`,
  5: (word) => `「${word}」の前に、数が足りません`,
  6: () => '深くもぐりすぎました。どこかで止まるようにしてください',
  7: () => 'いつまでも終わらないので、止めました',
  8: () => '線が 8 万本になったので、止めました',
  9: () => '長すぎて、入りません',
  10: (word) => `「${word}」の前に「おぼえる」がありません`,
  11: () => '0 では割れません',
  12: (word) => `「${word}」は、「かい」と「くりかえす」の間で使います`,
};
const TEXT = 65536;

export async function load(bytes) {
  const { exports: kame } = (await WebAssembly.instantiate(bytes)).instance;
  return (source, seed = 2687) => {
    // 全角の数字と記号も読めるように。どれも 1 文字を 1 文字に直すので、場所はずれない
    const text = source.replace(/[０-９．－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replaceAll('\0', ' ');
    const code = new TextEncoder().encode(text);
    if (code.length > 65000) return { lines: [], said: [], turtle: { x: 0, y: 0, head: 0 }, left: 0, error: { why: WHY[9](), start: 0, end: 0 } };
    new Uint8Array(kame.memory.buffer).set(code, TEXT);
    kame.draw(code.length, seed);
    const count = kame.lines.value; const flat = new Float32Array(kame.memory.buffer, 1048576, count * 6);
    const result = {
      lines: Array.from({ length: count }, (_, i) => flat.slice(i * 6, i * 6 + 6)),
      said: [...new Float64Array(kame.memory.buffer, 200704, kame.said.value)],
      turtle: { x: kame.x.value, y: kame.y.value, head: kame.head.value },
      left: kame.left.value,
    };
    if (kame.error.value) {
      const size = (end) => new TextDecoder().decode(code.slice(0, end)).length;
      const at = kame.errorAt.value;
      const [start, end] = [size(at), size(at + kame.errorLen.value)];
      result.error = { why: WHY[kame.error.value](source.slice(start, end)), start, end, row: source.slice(0, start).split('\n').length };
    }
    return result;
  };
}

/** 全部が入る枠。線の太さのぶんも足す */
export function frame(lines, edge = 12) {
  let [left, top, right, bottom] = [-20, -20, 20, 20];
  for (const [x0, y0, x1, y1, , wide] of lines) {
    left = Math.min(left, x0 - wide, x1 - wide); right = Math.max(right, x0 + wide, x1 + wide);
    top = Math.min(top, y0 - wide, y1 - wide); bottom = Math.max(bottom, y0 + wide, y1 + wide);
  }
  return [left - edge, top - edge, right - left + edge * 2, bottom - top + edge * 2];
}

export const paint = (color) => (color < 0 ? '#1b2230' : `hsl(${Math.round(color)} 75% 42%)`);

export function svg(lines) {
  const n = (x) => Math.round(x * 100) / 100;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${frame(lines).map(n).join(' ')}" stroke-linecap="round"><rect x="-10000" y="-10000" width="20000" height="20000" fill="#fff"/>${lines.map(([a, b, c, d, color, wide]) => `<path d="M${n(a)} ${n(b)}L${n(c)} ${n(d)}" stroke="${paint(color)}" stroke-width="${n(wide)}"/>`).join('')}</svg>\n`;
}
