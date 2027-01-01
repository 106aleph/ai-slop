// どんな言葉がスロップか。言葉ごとに、重さと、ひとこと。

/** @typedef {{ pattern: RegExp, weight: number, reason: string }} Rule */
/** @typedef {{ line: number, column: number, word: string, weight: number, reason: string }} Hit */

/** @type {[string, number, string][]} */
const WORDS = [
  ['念のため|一応|とりあえず', 2, 'なくても意味が変わらないなら、消せます'],
  ['なお、|ちなみに、', 1, '大事なことなら、前に書けます'],
  ['以上です。?|以上、', 2, '終わったことは、終わればわかります'],
  ['たぶん|おそらく|かもしれません|と思われます', 2, '確かめて、言い切れます'],
  ['いかがでしたか|参考になれば幸いです', 5, '読んだ人が決めます'],
  ['包括的|網羅的|シームレス|堅牢|革新的|次世代|最先端', 3, '何がどうなのかを書けます'],
  ['重要なのは|ことが重要です|言うまでもなく|と言えるでしょう', 3, 'その先だけで足ります'],
  ['させていただ[きくいけ]', 2, '「します」で足ります'],
  ['申し訳ありません|お詫び申し上げます', 3, '謝る前に、直せます'],
  ['あとで(?:やる|やります|直す|直します)|後日対応', 3, 'いつやるかを書けます'],
  ['(?:大幅に|劇的に|飛躍的に)(?:改善|向上|高速化)', 4, 'どのくらいかを、数字で書けます'],
  ['\\b(?:delve|leverage|seamless(?:ly)?|robust|comprehensive|cutting-edge|game-changer)\\b', 3, 'ふつうの言葉で書けます'],
  ["\\bIt(?:'|’)s (?:important|worth) (?:to note|noting) that\\b", 4, 'その先だけで足ります'],
  ['(?:[🚀✨🎉🔥💡]\\s*){2,}', 3, '絵文字は、1 つでも伝わります'],
];

/**
 * 消すか、短くするだけで直せるもの。
 * @type {[RegExp, string][]}
 */
const FIXES = [
  [/(?:念のため|一応|とりあえず)、?/uy, ''],
  [/(?:なお|ちなみに)、/uy, ''],
  [/以上です。?/uy, ''],
  [/いかがでしたか[？?。]?/uy, ''],
  [/参考になれば幸いです。?/uy, ''],
  [/言うまでもなく、?/uy, ''],
  [/させていただきます/uy, 'します'],
  [/させていただきました/uy, 'しました'],
  [/\bIt(?:'|’)s (?:important|worth) (?:to note|noting) that\s+/iuy, ''],
];

/** 直せるところだけ直した行。直せるところがなければ undefined。@param {string} text @param {Hit[]} hits */
export function mend(text, hits) {
  let out = text;
  // 後ろから直せば、前の場所はずれない
  for (const { column } of [...hits].sort((a, b) => b.column - a.column)) {
    for (const [pattern, to] of FIXES) {
      pattern.lastIndex = column - 1;
      const found = pattern.exec(out);
      if (found) {
        out = out.slice(0, column - 1) + to + out.slice(column - 1 + found[0].length);
        break;
      }
    }
  }
  return out === text ? undefined : /^\s*$/.test(out) ? '' : out.trimEnd();
}

const escape = (/** @type {string} */ text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const lines = (/** @type {string} */ text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

/** 設定から、決まりの一覧を作る。@returns {Rule[]} */
export function rules({ words = '', allow = '' } = {}) {
  const skip = new Set(lines(allow));
  const own = lines(words).map((line) => {
    const [word, reason = 'ここでは使わないことにした言葉です'] = line.split(/\s*=\s*/, 2);
    return /** @type {[string, number, string]} */ ([escape(word ?? ''), 3, reason]);
  });
  return [...own, ...WORDS].map(([pattern, weight, reason]) => ({
    weight,
    reason,
    // 見のがす言葉は、見つけたあとで外す
    pattern: new RegExp(pattern, 'giu'),
    skip,
  }));
}

/**
 * 足された行を調べる。行は番号つき。コードの中と、リンクの先は見ない。
 * @param {{ line: number, text: string, code?: boolean }[]} added
 * @param {ReturnType<typeof rules>} list
 * @returns {{ hits: Hit[], letters: number }}
 */
export function inspect(added, list) {
  /** @type {Hit[]} */
  const hits = [];
  let letters = 0;
  let pass = 0;
  for (const { line, text, code } of added) {
    // わざと書いたスロップ。slop-vscode と同じ書き方
    const ok = /\bslop-ok(-next)?\b/.exec(text);
    if (ok?.[1]) pass = line + 1;
    if (code || ok || line === pass) continue;
    // 場所がずれないように、同じ長さの空白にする
    const plain = text.replace(/`[^`]*`|\]\([^)]*\)|https?:\/\/\S+|<!--[^]*?(?:--!?>|$)/g, (found) => ' '.repeat(found.length));
    letters += plain.replace(/\s/g, '').length;
    /** @type {boolean[]} */
    const used = [];
    for (const { pattern, weight, reason, skip } of list) {
      for (const match of plain.matchAll(pattern)) {
        const word = match[0].trim();
        if (!word || skip.has(word) || used[match.index]) continue;
        for (let i = match.index; i < match.index + match[0].length; i++) used[i] = true;
        hits.push({ line, column: match.index + 1, word, weight, reason });
      }
    }
  }
  hits.sort((a, b) => a.line - b.line || a.column - b.column);
  return { hits, letters };
}

/** 点数。100 文字に重さ 5 で、だいたい 63 点。短い文章だけで高くならないように、少なくとも 80 文字と見る */
export function score(/** @type {{ weight: number }[]} */ hits, /** @type {number} */ letters) {
  const weight = hits.reduce((sum, hit) => sum + hit.weight, 0);
  return Math.round(100 * (1 - Math.exp((-weight * 20) / Math.max(letters, 80))));
}

export const verdict = (/** @type {number} */ points) => (points === 0 ? 'スロップは見つかりませんでした' : points < 25 ? '少しスロップです' : points < 60 ? 'スロップです' : 'とてもスロップです');
