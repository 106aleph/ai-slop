import { binary, instantiate } from 'virtual:engine';
import { judge, KINDS, toHits } from '../check/judge.ts';
import { canMark, clear, COLORS, erase, jump, mark, read, restore } from './paint.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (text: string) => { $('status').textContent = text; };
const engine = WebAssembly.compile(Uint8Array.from(atob(binary), (letter) => letter.charCodeAt(0)) as BufferSource).then((module) => instantiate(module));

async function look() {
  const { examine, places } = await engine;
  const { score } = judge(examine(read($('paper'))));
  return { score, hits: toHits(places()).filter(({ kind }) => wanted.has(kind)) };
}
// 線を引く種類。押して外せる
const wanted = new Set<number>(KINDS.keys());
let drawn = false;
for (const [kind, name] of KINDS.entries()) {
  const row = document.createElement('li');
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.setAttribute('aria-pressed', 'true');
  chip.onclick = () => { if (!wanted.delete(kind)) wanted.add(kind); chip.setAttribute('aria-pressed', String(wanted.has(kind))); if (drawn) $('mark').click(); };
  chip.style.borderColor = COLORS[kind]!;
  chip.textContent = name;
  row.append(chip);
  $('kinds').append(row);
}
$('mark').onclick = async () => {
  const { score, hits } = await look();
  const count = mark(hits);
  drawn = true;
  status(canMark() ? `${count} か所に引きました。スロップ度は ${score} です。` : `このブラウザーでは線を引けません。スロップ度は ${score} です。`);
};
$('next').onclick = () => { const { at, count } = jump(1); status(count ? `${count} か所のうちの ${at} か所目です。` : '先に、線を引いてください。'); };
$('erase').onclick = async () => {
  const count = erase((await look()).hits);
  const { score, hits } = await look();
  mark(hits);
  status(count ? `${count} か所を消しました。スロップ度は ${score} です。` : 'そのまま消せる言葉は、もうありません。');
};
$('restore').onclick = () => { const count = restore(); clear(); drawn = false; status(count ? '元に戻しました。' : '線だけ消しました。'); };
