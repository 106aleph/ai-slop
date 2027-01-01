import { binary, instantiate } from 'virtual:engine';
import { judge, KINDS, toHits, type Hit } from '../web/check/judge.ts';
import { COLORS, type erase, type jump, type mark, type read, type restore } from '../web/marker/paint.ts';

declare const slopMarker: { read: typeof read; mark: typeof mark; erase: typeof erase; jump: typeof jump; restore: typeof restore };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const engine = WebAssembly.compile(Uint8Array.from(atob(binary), (letter) => letter.charCodeAt(0)) as BufferSource).then((module) => instantiate(module));
let tab = 0;
let hits: Hit[] = [];
let found: Hit[] = [];
// 線を引く種類。この窓を閉じるまで覚えている
const wanted = new Set<number>(KINDS.keys());

async function inPage<A extends unknown[], R>(func: (...args: A) => R, ...args: A): Promise<R> {
  const [answer] = await chrome.scripting.executeScript({ target: { tabId: tab }, func, args });
  return answer!.result as R;
}
const status = (text: string) => { $('status').textContent = text; };

async function look() {
  for (const id of ['result', 'next', 'erase', 'restore']) $(id).hidden = true;
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  tab = active?.id ?? 0;
  let text: string;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab }, files: ['page.js'] });
    text = await inPage(() => slopMarker.read());
  } catch { status('このページは読めません。ふつうのページで開いてください。'); return; }
  const { examine, places } = await engine;
  const { score, verdict } = judge(examine(text));
  found = toHits(places());
  hits = found.filter(({ kind }) => wanted.has(kind));
  const marked = await inPage((found) => slopMarker.mark(found), hits);
  $('score').textContent = String(score);
  $('verdict').textContent = verdict;
  $('kinds').replaceChildren(...KINDS.map((name, kind) => {
    const row = document.createElement('li');
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.style.background = COLORS[kind]!;
    chip.setAttribute('aria-pressed', String(wanted.has(kind)));
    chip.onclick = () => { if (!wanted.delete(kind)) wanted.add(kind); void look(); };
    chip.textContent = name;
    row.append(chip, ` ${found.filter((hit) => hit.kind === kind).length} か所`);
    return row;
  }));
  $('result').hidden = false;
  $('next').hidden = !marked;
  $('erase').hidden = !hits.length;
  status(marked ? `${marked} か所に引きました。` : text.trim() ? '引くところがありませんでした。' : '文字がありません。');
  await chrome.action.setBadgeBackgroundColor({ color: '#111111' });
  await chrome.action.setBadgeText({ tabId: tab, text: String(score) });
}

$('erase').onclick = async () => {
  const count = await inPage((found) => slopMarker.erase(found), hits);
  if (!count) { status('そのまま消せる言葉は、ありませんでした。'); return; }
  await look();
  $('restore').hidden = false;
  status(`${count} か所を消しました。`);
};
$('next').onclick = async () => { const { at, count } = await inPage(() => slopMarker.jump(1)); status(count ? `${count} か所のうちの ${at} か所目です。` : '引いたところがありません。'); };
$('restore').onclick = async () => { await inPage(() => slopMarker.restore()); await look(); status('元に戻しました。'); };
$('again').onclick = look;
void look();
