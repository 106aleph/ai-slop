// どの部屋の上にも置く、看板の 1 段。階と、名前と、上下の階への道がある。
import { readFileSync } from 'node:fs';
import { dark, picture, ROOMS, type Room } from './rooms.ts';

const css = readFileSync(new URL('room.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\/\n/g, '').trim();
/** 公開している館 */
export const HALL = 'https://106aleph.github.io/ai-slop/';
const MARK = ['<!-- 部屋の帯 -->', '<!-- 帯ここまで -->'] as const;

/** 手提げ袋。帯のボタンでは小さく、開いたところでは、中に部屋の絵を入れる */
const bag = (inside = '') => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M34 34V24a16 16 0 0 1 32 0v10" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M14 32h72l6 62H8z" fill="${inside ? 'var(--wall)' : 'currentColor'}"${inside ? ' stroke="currentColor" stroke-width="5" stroke-linejoin="round"' : ''}/>${inside}</svg>`;
// 写せないブラウザーでは、選んでおく
const COPY = `<script>document.getElementById('take-copy').addEventListener('click',async({currentTarget:button})=>{const code=document.getElementById('take-code');try{await navigator.clipboard.writeText(code.textContent);button.textContent='コピーしました'}catch{getSelection()?.selectAllChildren(code);button.textContent='選びました'}});</script>`;

/** 持って帰るための 1 行。取り出すのは takeout.ts */
export const carry = (name: string) => `curl -L https://github.com/106aleph/ai-slop/archive/main.tar.gz | tar xz && node ai-slop-main/apps/web/takeout.ts ${name}`;
const sourceOf = (name: string) => `https://github.com/106aleph/ai-slop/${({ ci: 'blob/main/docs/ci.html', reserve: 'blob/main/docs/reserve.html', admin: 'tree/main/admin' } as Record<string, string>)[name] ?? `tree/main/apps/web/${name}`}`;
const take = (room: Room) => {
  const name = room.page.replace('.html', '');
  const inside = `<svg x="20" y="44" width="60" height="38" viewBox="0 0 160 90">${room.art}</svg>`;
  return `<div id="take" popover aria-labelledby="take-title"><div class="what">${bag(inside)}<h2 id="take-title">持って帰る</h2><button type="button" popovertarget="take" popovertargetaction="hide" aria-label="閉じる">✕</button></div><code id="take-code" tabindex="0">${carry(name).replaceAll('&', '&amp;')}</code><div class="how"><button id="take-copy" type="button">コピー</button><span>Node.js 22.18 以上</span><a href="${sourceOf(name)}">中身</a></div></div>${COPY}`;
};

/** ページに帯を入れる。もう入っていれば、入れ直す。alone は、持って帰った 1 部屋だけのとき */
export function furnish(html: string, page: string, alone?: { licenses: boolean }): string {
  const at = ROOMS.findIndex((room) => room.page === page);
  const room = ROOMS[at];
  if (!room) return html;
  // ROOMS は上の階から並んでいる
  const [up, down] = [ROOMS[at - 1], ROOMS[at + 1]];
  const way = (to: typeof up, mark: string, word: string) => to ? `<a href="${to.page}" aria-label="${word}の階、${to.floor}F ${to.name}" title="${to.floor}F ${to.name}">${mark}</a>` : '';
  const nav = alone
    ? `<a class="home" href="${HALL}">館内案内へ行く</a>${alone.licenses ? '<a href="licenses.html">使っている部品</a>' : ''}`
    : `<button class="bag" type="button" popovertarget="take" aria-label="持って帰る" title="持って帰る">${bag()}</button><a class="home" href="./">館内案内へ戻る</a>${way(down, '▼', '下')}${way(up, '▲', '上')}`;
  const bar = `${MARK[0]}<div class="sill"><b>${room.floor}F</b><h1>${room.name}</h1>${picture(room)}<nav aria-label="館内">${nav}</nav></div>${alone ? '' : take(room)}${MARK[1]}`;
  const look = `<style id="room">${css}\n:root { --wall: ${room.wall}; --on: ${dark(room.wall) ? '#fffdf6' : '#1b2230'}; }</style>`;
  const clean = html.replace(new RegExp(`${MARK[0]}[^]*?${MARK[1]}`), () => MARK[0]).replace(/<style id="room">[^]*?<\/style>\n?/, '').replace(/<html lang="ja"[^>]*>/, `<html lang="ja" data-floor="${room.floor}">`);
  const placed = clean.includes(MARK[0]) ? clean.replace(MARK[0], () => bar) : clean.replace(/<body[^>]*>/, (body) => `${body}\n${bar}`);
  return placed.replace('</head>', () => `${look}\n</head>`);
}
