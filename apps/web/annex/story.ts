// この場で動かせない部屋の見本。「何を渡すと、何が出てくるか」を、絵で見せる。
// 中身は live/records/ の、本当に動かした記録から写した。食い違うとテストが落ちる。
import { make } from './live.ts';

/** 1 コマ。上に何をしているか、下にその画面 */
type Frame = [caption: string, ...screen: Node[]];
const box = (className: string, ...inside: (Node | string)[]) => make('div', { className }, ...inside);
const line = (...inside: (Node | string)[]) => box('line', ...inside);
const mark = (text: string, className = 'hit') => make('mark', { className, textContent: text });
/** ファイルの絵。名前と、中身の行 */
const file = (name: string, ...lines: (Node | string)[]) => box('file', make('b', { textContent: name }), ...lines.map((one) => typeof one === 'string' ? line(one) : one));
const table = (head: string[], ...rows: string[][]) => make('table', {}, make('thead', {}, make('tr', {}, ...head.map((text) => make('th', { textContent: text })))), make('tbody', {}, ...rows.map((row) => make('tr', {}, ...row.map((text) => make('td', { textContent: text }))))));
const bar = (name: string, size: string, part: number) => { const one = box('bar', make('b', { textContent: name }), make('i'), size); one.style.setProperty('--part', `${part}%`); return one; };
const says = (who: string, text: string) => box(who === 'アレフ' ? 'says me' : 'says', make('b', { textContent: who }), make('span', { textContent: text }));
const server = (name: string, state: string, on = true) => box(on ? 'server' : 'server off', make('b', { textContent: name }), state);

const BOARD = ['●●●●●●●●', '●○●●●●●●', '●○○●○○●●', '●●●○●●○●', '●●●●○●○●', '●●●●○○●●', '●○●●●●●●', '●●●●●●●○'];
function board() {
  const one = box('reversi', ...BOARD.flatMap((row) => [...row].map((stone) => make('i', { className: stone === '●' ? 'black' : 'white' }))));
  one.setAttribute('role', 'img');
  one.setAttribute('aria-label', 'AI どうしの対局の、最後の盤');
  return one;
}

export const STORY: Record<string, () => Frame[]> = {
  slopgit: () => [
    ['メモを書いて、記録する', file('memo.txt', '手元では動いた')],
    ['書き足して、また記録する', file('memo.txt', '手元では動いた', line(mark('+ たぶん、もう動かない', 'plus')))],
    ['いつ何を直したか、さかのぼれる', box('log', line(make('b', { textContent: '3dcd75d' }), ' 念のため直した'), line(make('b', { textContent: '0443329' }), ' 最初のスロップ'))],
  ],
  slopsql: () => [
    ['表にしまっておく', table(['中身', '回数'], ['手元では動いた', '12'], ['仕様です', '30'], ['たぶん DNS', '7'])],
    ['「10 回より多いもの」と頼む', file('頼みごと', line('WHERE ', mark('回数 > 10')))],
    ['合うものだけが、多い順に出る', table(['中身', '回数'], ['仕様です', '30'], ['手元では動いた', '12'])],
  ],
  slopzip: () => [
    ['ファイルを渡す', bar('memo.txt', '49105 バイト', 100)],
    ['3 分の 1 に縮む', bar('memo.txt.gz', '15554 バイト', 33)],
    ['戻すと、1 文字も変わらない', bar('memo.txt', '49105 バイト', 100)],
  ],
  slopreversi: () => [
    ['AI どうしで打つと', board()],
    ['6 手読む ● が、2 手読む ○ に勝つ', box('big', '38 個差')],
    ['自分で打つときは、ブラウザーの盤で', file('強さ', '1 から 12 まで選べる', '困ったら、助言が出る')],
  ],
  slopssg: () => [
    ['文章のファイルを置く', file('hajimemashite.md', '# はじめました', 'tags: [お知らせ]')],
    ['1 回動かす', file('slopssg build diary', '3 ページ作りました')],
    ['ホームページができる', box('site', make('b', { textContent: 'はじめました' }), make('span', { textContent: 'お知らせ' }), box('words'), box('words'), box('words short'))],
  ],
  slopgpt: () => [
    ['スロップだけを読ませて育てる', file('slop.txt', '念のため', 'まとめ', 'いかがでしたか')],
    ['書き出しを渡す', box('big', '念のため')],
    ['続きを書くが、意味は通らない', file('続き', '念のためること', '自己紹', 'レビューは短加です。')],
  ],
  slopproxy: () => [
    ['サーバーを 2 台並べておく', box('servers', server('9001 番', '動いています'), server('9002 番', '動いています'))],
    ['1 台が止まる', box('servers', server('9001 番', '止まっています', false), server('9002 番', '動いています'))],
    ['見ている人は、気づかない', box('chat', says('サーバー', '9002 番が答えました'))],
  ],
  slopirc: () => [
    ['部屋に入って話す', box('chat', says('アレフ', 'だれか動作確認した？'), says('たぶん', 'CI がしました'))],
    ['遅れて来た人が「!さっき」と言う', box('chat', says('遅刻', '!さっき'))],
    ['その人にだけ、前の話が見える', box('chat', says('アレフ', 'だれか動作確認した？'), says('たぶん', 'CI がしました'))],
  ],
  slopregex: () => [
    ['探す形を書く', box('big', '念のため|たぶん')],
    ['合う行が、番号つきで出る', file('memo.txt', line('1 ', mark('念のため'), '、確認しました。'), line('2 ', mark('たぶん'), '、動きます。'), line('4 ', mark('念のため'), '、もう一度確認しました。'))],
    ['まとめて消すこともできる', file('memo.txt', '確認しました。', '動きます。', 'もう一度確認しました。')],
  ],
  slopwiki: () => [
    ['ページを読む', file('slop', 'スロップは、 AI が', '念のため書いた文章です。')],
    ['だれでも、その場で直せる', file('slop を直す', line(mark('念のため', 'plus'), ' と書き足す'))],
    ['前の版が、全部残る', table(['版', '大きさ'], ['新しい版', '26 文字'], ['前の版', '22 文字'])],
  ],
  slopqueue: () => [
    ['「1 秒後に、メモして」と頼む', file('メモ', '1 秒後にやる')],
    ['時間まで、待っている', server('メモ', '待っています', false)],
    ['時間が来ると、やってある', server('メモ', 'あとでやった')],
  ],
  slopdns: () => [
    ['名前を聞く', box('big', 'www.slop')],
    ['つなぎ先の番号を答える', box('big', '127.0.0.1')],
    ['聞けば、いろいろ答える', file('皇紀.slop', 'いまは皇紀 2687 年です'), file('12*3+4.計算.slop', '40')],
  ],
  slopedit: () => [
    ['ふつうに書く', file('メモ.txt', line(mark('念のため'), '、確認しました。'), line(mark('たぶん'), '、大丈夫です。'), '本番では、まだ見ていません。')],
    ['Ctrl+E で、続きをスロップで書いてくれる', file('メモ.txt', '本番では、まだ見ていません。', line(mark('なお、念のため、もう一度確認することをおすすめします。', 'plus')))],
    ['Ctrl+S でしまう', file('メモ.txt', '保存しました')],
  ],
  'slop-action': () => [
    ['PR で、文章を足す', file('README.md', line(mark('+ 念のため', 'plus')), line(mark('+ たぶん', 'plus')), line(mark('+ いかがでしたか', 'plus')))],
    ['勝手に点数が付く', box('big', '89 点')],
    ['どの言葉かも、教えてくれる', table(['言葉', 'ひとこと'], ['たぶん', '確かめて、言い切れます'], ['いかがでしたか', '読んだ人が決めます'])],
  ],
  'slop-vscode': () => [
    ['書いたそばから、波線が付く', file('memo.md', line(mark('念のため、', 'wave'), '確認しました。'), line(mark('いかがでしたか？', 'wave')), '速くなりました。')],
    ['「全部直す」を押す', file('とてもスロップ', '83 点（2 か所）')],
    ['スロップが消える', file('memo.md', '確認しました。', '速くなりました。')],
  ],
};

export const story = (name: string) => make('ol', { className: 'story' }, ...STORY[name]!().map(([caption, ...screen]) => make('li', {}, make('p', { textContent: caption }), make('div', { className: 'screen' }, ...screen))));
