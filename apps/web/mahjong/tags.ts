// 席の名札。遠隔対戦では人が座っている席に、牌譜では全部の席に出す。
import { table } from './desk.ts';
import { $, icon, text } from './page.ts';

/** 名札。人が座っている席にだけ出す。いなくなった人は、薄くなって、AI の印が付く */
export const ROBOT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M5 9h14v10H5zM2 12v4M22 12v4M9 13v2M15 13v2"/></svg>';
export const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.2-8 8-8s8 3 8 8"/></svg>';
export function label(seats: readonly { name: string | null; gone: boolean }[], pick?: (seat: number) => void) {
  $('tags').replaceChildren(...seats.flatMap(({ name, gone }, i) => {
    if (!i || !name) return [];
    const one = text(pick ? 'button' : 'b', gone ? 'gone' : '', name);
    if (pick) one.onclick = () => pick(i);
    one.dataset.seat = String(i);
    if (gone) one.prepend(icon(ROBOT));
    return [one];
  }));
  placeTags();
}
export function placeTags() {
  const { clientWidth } = $('stage');
  // 狭い画面の牌譜では、上に並ぶボタンをよける
  const roof = clientWidth < 620 && document.body.classList.contains('viewing') ? 78 : 18;
  for (const one of $('tags').children as HTMLCollectionOf<HTMLElement>) {
    const { x, y } = table.front(Number(one.dataset.seat), 12.6);
    const half = one.offsetWidth / 2 + 6;
    Object.assign(one.style, { left: `${Math.min(clientWidth - half, Math.max(half, x))}px`, top: `${Math.max(roof, y)}px` });
  }
}
