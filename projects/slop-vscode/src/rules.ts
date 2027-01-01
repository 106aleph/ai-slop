// スロップな言葉と、直し方。直し方が null のものは、人が考えるしかない。

export interface Rule {
  pattern: RegExp;
  weight: number;
  reason: string;
  /** 直したあとの文字。$1 なども使える */
  fix: string | null;
}

const rule = (pattern: RegExp, weight: number, reason: string, fix: string | null = null): Rule => ({ pattern, weight, reason, fix });

export const RULES: Rule[] = [
  rule(/(?:念のため|一応|とりあえず)、?/gu, 2, '消しても、意味は変わりません', ''),
  rule(/(?:なお|ちなみに)、/gu, 1, '消しても、意味は変わりません', ''),
  rule(/(?:たぶん|おそらく|きっと)、?/gu, 2, '確かめてから、言い切りましょう', ''),
  rule(/(です|ます|ました)(?:ね|よね)。/gu, 1, '同意は求めなくてもかまいません', '$1。'),
  rule(/(?:である)?と言えるでしょう/gu, 3, '言えるなら、言いましょう', 'です'),
  rule(/(?:と思われます|と考えられます)/gu, 2, 'だれが思ったのかを書きましょう'),
  rule(/することができます/gu, 2, '短くできます', 'できます'),
  rule(/することが(?:重要|大切)です/gu, 3, 'しましょう、で足ります', 'しましょう'),
  rule(/を(?:行い|おこない)ます/gu, 2, '短くできます', 'します'),
  rule(/させていただきます/gu, 2, '「します」で足ります', 'します'),
  rule(/させていただきました/gu, 2, '「しました」で足ります', 'しました'),
  rule(/以上です。/gu, 2, '終わったことは、終わればわかります', ''),
  rule(/いかがでしたか[？?。]?/gu, 5, '読んだ人が決めます', ''),
  rule(/(?:ご)?参考になれば幸いです。?/gu, 4, '読んだ人が決めます', ''),
  rule(/言うまでもなく、?/gu, 3, '言うまでもないなら、言わなくてもかまいません', ''),
  rule(/(?:結論から言うと|結論として)、/gu, 2, 'そのまま結論を書けます', ''),
  rule(/(?:包括的|網羅的|シームレス|堅牢|革新的|次世代|最先端)(?:な|に|の)?/gu, 3, '何がどうなのかを書きましょう'),
  rule(/(?:大幅|劇的|飛躍的)に(?:改善|向上|高速化)/gu, 4, 'どのくらいかを、数字で書きましょう'),
  rule(/(?:あとで|後ほど)(?:やり|直し|対応し)ます|後日対応/gu, 3, 'いつやるかを書くか、やらないと書きましょう'),
  rule(/TODO(?![:(])/gu, 1, 'だれが、いつやるかを書きましょう'),
  rule(/\b(?:delve into)\b/giu, 3, 'ふつうの言葉で書けます', 'look at'),
  rule(/\bleverage\b/gu, 3, 'ふつうの言葉で書けます', 'use'),
  rule(/\b(?:seamless(?:ly)?|robust|comprehensive|cutting-edge)\s/giu, 3, '消しても、意味は変わりません', ''),
  rule(/\bIt(?:'|’)s (?:important|worth) (?:to note|noting) that\s/gu, 4, '消しても、意味は変わりません', ''),
  rule(/(?:[🚀✨🎉🔥💡]\uFE0F?\s*){2,}/gu, 3, '絵文字は、1 つでも伝わります'),
];

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** 設定で足した言葉を、決まりにする */
export function extra(words: Record<string, string>): Rule[] {
  return Object.entries(words)
    .filter(([word]) => word.trim() !== '')
    .map(([word, fix]) => rule(new RegExp(escape(word), 'gu'), 2, 'ここでは、別の言い方をすることにしています', String(fix).replaceAll('$', '$$$$')));
}
