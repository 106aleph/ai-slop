// スロップの消し方。言語サーバーと、ブラウザーの拡張機能で使い回す。
export interface Fix { title: string; from: number; to: number; text: string }

/** そのまま消しても文が壊れない言葉だけ。「かもしれません」のような文末は、人が直すしかない。 */
const REMOVABLE = /^(たぶん|おそらく|念のため|基本的に|まとめると|間違いなく)$/;
const ENDINGS: Record<string, string> = { 'と言えるでしょう': 'です', 'と思われます': 'です', 'と考えられます': 'です' };

export function fixFor(text: string, from: number, to: number): Fix | null {
  const word = text.slice(from, to);
  if (REMOVABLE.test(word)) return { title: `「${word}」を消す`, from, to: to + text.slice(to).match(/^[、,]? ?/)![0].length, text: '' };
  const ending = ENDINGS[word];
  // 「終わると思われます」は「終わる」、「要点と言えるでしょう」は「要点です」
  if (ending && /[うくぐすつぬぶむるただいん]/.test(text[from - 1] ?? '')) return { title: `「${word}」を取る`, from, to, text: '' };
  return ending ? { title: `「${ending}」と言い切る`, from, to, text: ending } : null;
}
