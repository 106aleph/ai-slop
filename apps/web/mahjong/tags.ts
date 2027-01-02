// 人が座っている席の名札。遠隔対戦と牌譜で使う。
import { table } from './desk.ts';
import { $, icon, text } from './page.ts';

/** 名札。人が座っている席にだけ出す。いなくなった人は、薄くなって、AI の印が付く */
export const ROBOT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M5 9h14v10H5zM2 12v4M22 12v4M9 13v2M15 13v2"/></svg>';
export const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.2-8 8-8s8 3 8 8"/></svg>';
export function label(seats: readonly { name: string | null; gone: boolean }[]) {
  $('tags').replaceChildren(...seats.flatMap(({ name, gone }, i) => {
    if (!i || !name) return [];
    const one = text('b', gone ? 'gone' : '', name);
    one.dataset.seat = String(i);
    if (gone) one.prepend(icon(ROBOT));
    return [one];
  }));
  placeTags();
}
export function placeTags() {
  const { clientWidth } = $('stage');
  for (const one of $('tags').children as HTMLCollectionOf<HTMLElement>) {
    const { x, y } = table.front(Number(one.dataset.seat), 12.6);
    const half = one.offsetWidth / 2 + 6;
    Object.assign(one.style, { left: `${Math.min(clientWidth - half, Math.max(half, x))}px`, top: `${Math.max(18, y)}px` });
  }
}
