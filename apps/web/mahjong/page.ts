// 画面の部品を、探して、作って、書きかえる。麻雀のことは何も知らない。
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 動きを減らす設定 */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 上の帯などのボタンが、入っているか */
export const on = (id: string) => $(id).getAttribute('aria-pressed') === 'true';
/** 読み上げのためだけの、今の様子 */
export const note = (text: string) => { $('note').textContent = text; };
export const text = (tag: string, className: string, body: string) => { const one = document.createElement(tag); one.className = className; one.textContent = body; return one; };
export const icon = (svg: string) => { const one = document.createElement('i'); one.innerHTML = svg; return one; };
