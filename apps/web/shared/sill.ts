// どの部屋の上にも置く、看板の 1 段。階と、名前と、上下の階への道がある。
import { readFileSync } from 'node:fs';
import { dark, picture, ROOMS } from './rooms.ts';

const css = readFileSync(new URL('room.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\/\n/g, '').trim();
const MARK = ['<!-- 部屋の帯 -->', '<!-- 帯ここまで -->'] as const;

/** ページに帯を入れる。もう入っていれば、入れ直す */
export function furnish(html: string, page: string): string {
  const at = ROOMS.findIndex((room) => room.page === page);
  const room = ROOMS[at];
  if (!room) return html;
  // ROOMS は上の階から並んでいる
  const [up, down] = [ROOMS[at - 1], ROOMS[at + 1]];
  const way = (to: typeof up, mark: string, word: string) => to ? `<a href="${to.page}" aria-label="${word}の階、${to.floor}F ${to.name}" title="${to.floor}F ${to.name}">${mark}</a>` : '';
  const bar = `${MARK[0]}<div class="sill"><b>${room.floor}F</b><h1>${room.name}</h1>${picture(room)}<nav aria-label="館内"><a class="home" href="./">館内案内へ戻る</a>${way(down, '▼', '下')}${way(up, '▲', '上')}</nav></div>${MARK[1]}`;
  const look = `<style id="room">${css}\n:root { --wall: ${room.wall}; --on: ${dark(room.wall) ? '#fffdf6' : '#1b2230'}; }</style>`;
  const clean = html.replace(new RegExp(`${MARK[0]}[^]*?${MARK[1]}`), () => MARK[0]).replace(/<style id="room">[^]*?<\/style>\n?/, '').replace(/<html lang="ja"[^>]*>/, `<html lang="ja" data-floor="${room.floor}">`);
  const placed = clean.includes(MARK[0]) ? clean.replace(MARK[0], () => bar) : clean.replace(/<body[^>]*>/, (body) => `${body}\n${bar}`);
  return placed.replace('</head>', () => `${look}\n</head>`);
}
