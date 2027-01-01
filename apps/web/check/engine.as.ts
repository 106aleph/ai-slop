// AssemblyScript。WebAssembly に変換して、ブラウザーの Web Worker の中で動かす。
// 文章は UTF-16 のまま受け取り、数えた結果と、見つけた言葉の場所を返す。

/** 見つけた言葉を 1 つ 3 つの数（始まり、長さ、種類）で並べたもの */
let hits: Int32Array = new Int32Array(0);
let counts: Int32Array = new Int32Array(0);

const enum Kind { Hedge, Filler, Apology, Promise, Boast }
const KINDS = 5;

const WORDS: string[][] = [
  // 逃げ
  ['たぶん', 'おそらく', 'かもしれません', 'かもしれない', '気がします', '気がする', 'と思われます', 'と考えられます', '諸説あり', '場合によります', '基本的に'],
  // 中身のない言葉
  ['念のため', 'いい感じ', 'さまざまな', '様々な', '重要です', '大切です', 'と言えるでしょう', 'いかがでしたか', 'シームレス', '革新的', '包括的', '付録', 'スロップ', 'まとめると'],
  // 謝罪
  ['申し訳', 'すみません', 'ごめんなさい', '失礼しました', 'お詫び'],
  // あとでやる
  ['TODO', 'FIXME', 'あとで', '今後の課題', '検討中', '検討します', '予定です', '未定'],
  // 自信
  ['完璧', '完遂', '間違いなく', '必ず', '最高の', '圧倒的', '究極'],
];

@inline function isEnd(c: i32): bool { return c == 0x3002 || c == 0xff01 || c == 0xff1f || c == 0x21 || c == 0x3f || c == 0x0a; }
@inline function isSpace(c: i32): bool { return c <= 0x20 || c == 0x3000 || c == 0xa0; }
@inline function isEmoji(c: u32): bool { return (c >= 0x1f300 && c <= 0x1faff) || (c >= 0x2600 && c <= 0x27bf); }

function hash(text: string, from: i32, to: i32): u64 {
  let value: u64 = 14695981039346656037;
  for (let i = from; i < to; i++) { value ^= <u64>text.charCodeAt(i); value *= 1099511628211; }
  return value;
}

/** 行の飾り（見出し、箇条書き、表）かどうか */
function isDecorated(text: string, from: i32, to: i32): bool {
  while (from < to && isSpace(text.charCodeAt(from))) from++;
  if (from >= to) return false;
  const c = text.charCodeAt(from);
  if (c == 0x23 || c == 0x7c || c == 0x30fb || c == 0x2022) return true; // # | ・ •
  const next = from + 1 < to ? text.charCodeAt(from + 1) : 0;
  if ((c == 0x2d || c == 0x2a || c == 0x2b) && next == 0x20) return true; // - * +
  let i = from;
  while (i < to && text.charCodeAt(i) >= 0x30 && text.charCodeAt(i) <= 0x39) i++;
  return i > from && i + 1 < to && text.charCodeAt(i) == 0x2e && text.charCodeAt(i + 1) == 0x20; // 1.
}

/**
 * 数えた結果: [文字数, 文の数, 空でない行数, 飾りの行数, 絵文字の数, 同じ文の数, 種類ごとの言葉の数 × 5]
 */
export function examine(text: string): Int32Array {
  const length = text.length;
  counts = new Int32Array(6 + KINDS);
  const found: i32[] = [];
  const seen = new Set<u64>();
  let sentence = 0;
  let line = 0;

  for (let i = 0; i <= length; i++) {
    const c = i < length ? text.charCodeAt(i) : 0x0a;
    if (isEnd(c)) {
      let from = sentence;
      while (from < i && isSpace(text.charCodeAt(from))) from++;
      if (from < i) {
        counts[1]++;
        // 短い文は偶然同じになるので、数えない
        if (i - from >= 6) {
          const id = hash(text, from, i);
          if (seen.has(id)) counts[5]++; else seen.add(id);
        }
      }
      sentence = i + 1;
    }
    if (c == 0x0a) {
      let from = line;
      while (from < i && isSpace(text.charCodeAt(from))) from++;
      if (from < i) { counts[2]++; if (isDecorated(text, from, i)) counts[3]++; }
      line = i + 1;
    }
    if (i == length) break;
    if (!isSpace(c) && (c < 0xdc00 || c > 0xdfff)) counts[0]++;
    if (isEmoji(<u32>text.codePointAt(i))) counts[4]++;
  }

  for (let i = 0; i < length;) {
    let best = 0;
    let kind = 0;
    for (let k = 0; k < KINDS; k++) {
      const words = WORDS[k];
      for (let w = 0; w < words.length; w++) {
        const word = words[w];
        if (word.length > best && i + word.length <= length && text.substr(i, word.length) == word) { best = word.length; kind = k; }
      }
    }
    if (best > 0) { counts[6 + kind]++; found.push(i); found.push(best); found.push(kind); i += best; } else i++;
  }

  hits = new Int32Array(found.length);
  for (let i = 0; i < found.length; i++) hits[i] = found[i];
  return counts;
}

export function places(): Int32Array { return hits; }
