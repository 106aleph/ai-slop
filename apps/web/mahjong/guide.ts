// 役の一覧を見せる。中身は book.ts にある。
import { bookFor } from './book.ts';
import { rules } from './choices.ts';
import { desk, small, tileName } from './desk.ts';
import { $, text } from './page.ts';
import { parse } from './tiles.ts';

/** 役の一覧を開く。閉じたら、押したところへ戻る */
export function read(from: HTMLElement) {
  $('pages').replaceChildren(...bookFor(desk.game?.rules ?? rules()).map(({ title, pages }) => {
    const part = document.createElement('section');
    const list = document.createElement('dl');
    list.append(...pages.map(({ name, han: [closed, open], tiles, note }) => {
      const one = document.createElement('div');
      one.append(text('dt', '', name), text('dd', 'han', !open ? '鳴けない' : open < closed ? `鳴くと ${open}` : ''));
      if (tiles) {
        // 同じ牌の番号は、組をまたいで数える
        const all = parse(tiles);
        let at = 0;
        const row = text('dd', 'tiles', '');
        row.setAttribute('role', 'img');
        row.setAttribute('aria-label', all.map(tileName).join(' '));
        row.append(...tiles.split(' ').flatMap((group, i) => { const own = all.slice(at, at += group.length - 1).map((tile) => small(tile)); return i ? [text('span', 'gap', ''), ...own] : own; }));
        one.append(row);
      }
      if (note) one.append(text('dd', 'notes', note));
      return one;
    }));
    part.append(text('h3', '', title), list);
    return part;
  }));
  $('book').hidden = false;
  $('book').scrollTop = 0;
  $('shut').focus({ preventScroll: true });
  $('shut').onclick = () => { $('book').hidden = true; (from.isConnected ? from : $('guide')).focus(); };
}
$('book').onkeydown = ({ key }) => { if (key === 'Escape') $('shut').click(); };
