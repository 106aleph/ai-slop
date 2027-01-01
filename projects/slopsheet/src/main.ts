import { readCsv, writeCsv } from './csv.ts';
import { names } from './functions.ts';
import { CellError } from './functions.ts';
import { cellName, columnName, COLUMNS, ROWS } from './formula.ts';
import { Sheet, type Point } from './sheet.ts';

const $ = <T extends HTMLElement = HTMLButtonElement>(id: string): T => document.getElementById(id) as T;
const view = $<HTMLDivElement>('view');
const cells = $<HTMLDivElement>('cells');
const editor = $<HTMLInputElement>('editor');
const formula = $<HTMLInputElement>('formula');
const note = $<HTMLParagraphElement>('note');
const [WIDTH, HEIGHT, LEFT, TOP] = [104, 28, 52, 28];
const KEY = 'slopsheet';

let sheet = new Sheet();
let at: Point = { column: 0, row: 0 };
let from: Point = at;
let copied: { text: string; from: Point } | null = null;

$('names').append(...names.map((name) => Object.assign(document.createElement('option'), { value: `=${name}(` })));
$('space').style.cssText = `width:${LEFT + COLUMNS * WIDTH}px;height:${TOP + ROWS * HEIGHT}px`;

const area = () => ({ left: Math.min(at.column, from.column), right: Math.max(at.column, from.column), top: Math.min(at.row, from.row), bottom: Math.max(at.row, from.row) });
const clamp = (value: number, most: number): number => Math.max(0, Math.min(most - 1, value));

// 見えているところだけを描く。1 万行あっても、部品は画面の分しかない
function draw(): void {
  const [firstColumn, firstRow] = [Math.floor(view.scrollLeft / WIDTH), Math.floor(view.scrollTop / HEIGHT)];
  const lastColumn = Math.min(COLUMNS - 1, firstColumn + Math.ceil(view.clientWidth / WIDTH));
  const lastRow = Math.min(ROWS - 1, firstRow + Math.ceil(view.clientHeight / HEIGHT));
  const box = area();
  const parts: HTMLElement[] = [];
  const put = (text: string, kind: string, x: number, y: number, width: number, role: string): HTMLElement => {
    const part = document.createElement('div');
    part.className = `c ${kind}`;
    part.textContent = text;
    part.style.cssText = `left:${x}px;top:${y}px;width:${width}px;height:${HEIGHT}px`;
    part.setAttribute('role', role);
    parts.push(part);
    return part;
  };
  const x = (column: number): number => LEFT + column * WIDTH - view.scrollLeft;
  const y = (row: number): number => TOP + row * HEIGHT - view.scrollTop;
  const row = (): void => {
    const line = document.createElement('div');
    line.setAttribute('role', 'row');
    line.append(...parts.splice(0));
    lines.push(line);
  };
  const lines: HTMLElement[] = [];
  const corner = put('', 'h', 0, 0, LEFT, 'columnheader');
  corner.style.zIndex = '3';
  corner.setAttribute('aria-label', '表の角');
  for (let c = firstColumn; c <= lastColumn; c++) put(columnName(c), `h${c >= box.left && c <= box.right ? ' s' : ''}`, x(c), 0, WIDTH, 'columnheader');
  row();
  for (let r = firstRow; r <= lastRow; r++) {
    put(String(r + 1), `h${r >= box.top && r <= box.bottom ? ' s' : ''}`, 0, y(r), LEFT, 'rowheader');
    for (let c = firstColumn; c <= lastColumn; c++) {
      const value = sheet.value(c, r);
      const kind = value instanceof CellError ? 'e b' : typeof value === 'number' ? 'n' : typeof value === 'boolean' ? 'b' : '';
      const picked = c >= box.left && c <= box.right && r >= box.top && r <= box.bottom;
      const active = c === at.column && r === at.row;
      const part = put(sheet.text(c, r), `${kind}${picked ? ' s' : ''}${active ? ' a' : ''}`, x(c), y(r), WIDTH, 'gridcell');
      part.dataset.at = `${c},${r}`;
      part.setAttribute('aria-selected', String(picked));
      if (active) part.id = 'active';
    }
    row();
  }
  cells.replaceChildren(...lines);
  if (document.getElementById('active')) view.setAttribute('aria-activedescendant', 'active');
  else view.removeAttribute('aria-activedescendant');
}

function show(message?: string): void {
  const value = sheet.value(at.column, at.row);
  $('where').textContent = cellName(at.column, at.row);
  if (document.activeElement !== formula) formula.value = sheet.input(at.column, at.row);
  note.classList.toggle('bad', message === undefined && value instanceof CellError);
  const box = area();
  let text = message ?? '';
  if (message === undefined && value instanceof CellError) text = value.message;
  else if (message === undefined && (box.left !== box.right || box.top !== box.bottom)) {
    const { rows } = sheet.size();
    let [sum, count] = [0, 0];
    for (let r = box.top; r <= Math.min(box.bottom, rows - 1); r++) for (let c = box.left; c <= box.right; c++) {
      const v = sheet.value(c, r);
      if (typeof v === 'number') [sum, count] = [sum + v, count + 1];
    }
    text = count ? `合計 ${Number(sum.toPrecision(12))}　平均 ${Number((sum / count).toPrecision(8))}　数 ${count} 個` : '';
  }
  note.textContent = text;
  draw();
}

function move(column: number, row: number, extend = false): void {
  at = { column: clamp(column, COLUMNS), row: clamp(row, ROWS) };
  if (!extend) from = at;
  const [x, y] = [at.column * WIDTH, at.row * HEIGHT];
  if (x < view.scrollLeft) view.scrollLeft = x;
  else if (x + WIDTH + LEFT > view.scrollLeft + view.clientWidth) view.scrollLeft = x + WIDTH + LEFT - view.clientWidth;
  if (y < view.scrollTop) view.scrollTop = y;
  else if (y + HEIGHT + TOP > view.scrollTop + view.clientHeight) view.scrollTop = y + HEIGHT + TOP - view.clientHeight;
  show();
}

function keep(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sheet.entries()));
  } catch {
    show('このブラウザーには、しまえませんでした。CSV にして残してください');
  }
}

function edited(message?: string): void {
  show(message);
  keep();
}

// ---- 書く ----

function startEdit(text: string): void {
  const [x, y] = [LEFT + at.column * WIDTH, TOP + at.row * HEIGHT];
  editor.hidden = false;
  editor.style.cssText = `left:${x}px;top:${y}px;width:${Math.max(WIDTH, 220)}px;height:${HEIGHT + 2}px`;
  editor.value = text;
  editor.focus();
}

function endEdit(save: boolean): void {
  if (editor.hidden) return;
  editor.hidden = true;
  if (save) sheet.set(at.column, at.row, editor.value);
  view.focus({ preventScroll: true });
  edited();
}

editor.addEventListener('keydown', (event) => {
  event.stopPropagation();
  // 変換の途中の Enter は、決めるためのもの
  if (event.isComposing) return;
  if (event.key === 'Escape') endEdit(false);
  else if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault();
    endEdit(true);
    const by = event.shiftKey ? -1 : 1;
    if (event.key === 'Enter') move(at.column, at.row + by);
    else move(at.column + by, at.row);
  }
});
editor.addEventListener('blur', () => endEdit(true));
formula.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  formula.value = sheet.input(at.column, at.row);
  view.focus();
});
$('bar').addEventListener('submit', (event) => {
  event.preventDefault();
  sheet.set(at.column, at.row, formula.value);
  view.focus();
  move(at.column, at.row + 1);
  keep();
});
formula.addEventListener('change', () => {
  sheet.set(at.column, at.row, formula.value);
  edited();
});

// ---- 動く、選ぶ ----

view.addEventListener('keydown', (event) => {
  const command = event.ctrlKey || event.metaKey;
  const page = Math.max(1, Math.floor(view.clientHeight / HEIGHT) - 2);
  const steps: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], PageUp: [0, -page], PageDown: [0, page], Enter: [0, event.shiftKey ? -1 : 1] };
  const step = steps[event.key];
  if (event.isComposing) return;
  if (command) {
    const { columns, rows } = sheet.size();
    if (event.key === 'z' || event.key === 'y') travel(event.key === 'z' && !event.shiftKey ? 'undo' : 'redo');
    else if (event.key === 'a') {
      from = { column: 0, row: 0 };
      at = { column: clamp(columns - 1, COLUMNS), row: clamp(rows - 1, ROWS) };
      show();
    } else if (event.key === 'd') fillDown();
    else if (event.key === 'Home') move(0, 0, event.shiftKey);
    else if (event.key === 'End') move(columns - 1, rows - 1, event.shiftKey);
    else return;
  } else if (step) move(at.column + step[0], at.row + step[1], event.shiftKey && event.key !== 'Enter');
  else if (event.key === 'Home') move(0, at.row, event.shiftKey);
  else if (event.key === 'F2') startEdit(sheet.input(at.column, at.row));
  else if (event.key === 'Delete' || event.key === 'Backspace') {
    sheet.change(each(() => ''));
    edited();
  } else if (event.key.length === 1 && !event.altKey) startEdit('');
  else if (event.key === 'Process') return startEdit(''); // 日本語の入力が始まった
  else return;
  // 打った字は、開いた入力欄に入るので止めない
  if (editor.hidden) event.preventDefault();
  else if (event.key === 'F2') event.preventDefault();
});

const pointOf = (event: PointerEvent): Point | undefined => {
  const found = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-at]')?.dataset.at?.split(',').map(Number);
  return found && { column: found[0]!, row: found[1]! };
};
let dragging = false;
view.addEventListener('pointerdown', (event) => {
  const point = event.target !== editor && pointOf(event);
  if (!point) return;
  endEdit(true);
  move(point.column, point.row, event.shiftKey);
  dragging = event.pointerType === 'mouse';
});
view.addEventListener('pointermove', (event) => {
  const point = dragging && pointOf(event);
  if (point && (point.column !== at.column || point.row !== at.row)) move(point.column, point.row, true);
});
addEventListener('pointerup', () => (dragging = false));
view.addEventListener('dblclick', () => startEdit(sheet.input(at.column, at.row)));
view.addEventListener('scroll', draw);
new ResizeObserver(draw).observe(view);

// ---- 写す、はる ----

function* each(input: (column: number, row: number) => string): Generator<[number, number, string]> {
  const box = area();
  for (let r = box.top; r <= box.bottom; r++) for (let c = box.left; c <= box.right; c++) yield [c, r, input(c, r)];
}
const rows = (read: (column: number, row: number) => string): string[][] => {
  const box = area();
  return Array.from({ length: box.bottom - box.top + 1 }, (_, r) => Array.from({ length: box.right - box.left + 1 }, (_, c) => read(box.left + c, box.top + r)));
};

for (const kind of ['copy', 'cut'] as const) {
  view.addEventListener(kind, (event) => {
    if (event.target === editor) return;
    event.preventDefault();
    const text = writeCsv(rows((c, r) => sheet.text(c, r)), '\t');
    event.clipboardData?.setData('text/plain', text);
    copied = { text, from: { column: area().left, row: area().top } };
    inputs = rows((c, r) => sheet.input(c, r));
    if (kind === 'cut') {
      sheet.change(each(() => ''));
      copied = null;
      edited();
    }
  });
}
let inputs: string[][] = [];
view.addEventListener('paste', (event) => {
  if (event.target === editor) return;
  event.preventDefault();
  const text = event.clipboardData?.getData('text/plain').replaceAll('\r\n', '\n') ?? '';
  // ここで写したものなら、値ではなく式をはる
  const own = copied?.text === text ? copied : null;
  const source = own ? inputs : readCsv(text, '\t');
  const box = area();
  const wide = Math.max(...source.map((row) => row.length));
  // 選んだところが大きければ、くり返してうめる
  const high = (box.bottom - box.top + 1) % source.length ? source.length : box.bottom - box.top + 1;
  const across = (box.right - box.left + 1) % wide ? wide : box.right - box.left + 1;
  const list: [number, number, string][] = [];
  for (let r = 0; r < high; r++) for (let c = 0; c < across; c++) {
    const [y, x] = [r % source.length, c % wide];
    const input = source[y]![x] ?? '';
    list.push([box.left + c, box.top + r, own ? sheet.moved(input, box.left + c - own.from.column - x, box.top + r - own.from.row - y) : input]);
  }
  sheet.change(list);
  from = { column: box.left, row: box.top };
  at = { column: clamp(box.left + across - 1, COLUMNS), row: clamp(box.top + high - 1, ROWS) };
  edited();
});

/** いちばん上の行を、選んだ下まで写す */
function fillDown(): void {
  const { top } = area();
  sheet.change(each((c, r) => sheet.moved(sheet.input(c, top), 0, r - top)));
  edited();
}

// ---- 道具 ----

function travel(how: 'undo' | 'redo'): void {
  const point = sheet[how]();
  if (point) move(point.column, point.row);
  edited(point ? undefined : 'これ以上ありません');
}
$('undo').addEventListener('click', () => travel('undo'));
$('redo').addEventListener('click', () => travel('redo'));
for (const [id, what, sign] of [['row-add', 'row', 1], ['row-del', 'row', -1], ['col-add', 'column', 1], ['col-del', 'column', -1]] as const) {
  $(id).addEventListener('click', () => {
    const box = area();
    const [start, count] = what === 'row' ? [box.top, box.bottom - box.top + 1] : [box.left, box.right - box.left + 1];
    sheet.insert(what, start, sign * count);
    edited();
  });
}
$('open').addEventListener('click', () => $('file').click());
$<HTMLInputElement>('file').addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const list = readCsv(await file.text());
  const { columns, rows: old } = sheet.size();
  const next = new Map<string, [number, number, string]>();
  for (let r = 0; r < old; r++) for (let c = 0; c < columns; c++) next.set(`${c},${r}`, [c, r, '']);
  list.forEach((row, r) => row.forEach((text, c) => next.set(`${c},${r}`, [c, r, text])));
  sheet.change(next.values());
  move(0, 0);
  edited(`${file.name} を開きました（${list.length} 行）。前の表には「戻す」で戻れます`);
});
$('save').addEventListener('click', () => {
  const { columns, rows: count } = sheet.size();
  const text = writeCsv(Array.from({ length: count }, (_, r) => Array.from({ length: columns }, (_, c) => sheet.text(c, r))));
  const link = document.createElement('a');
  // BOM をつけて、ほかの表計算でも日本語が化けないようにする
  link.href = URL.createObjectURL(new Blob([`\ufeff${text}\n`], { type: 'text/csv' }));
  link.download = 'slopsheet.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});
const SAMPLE = [
  ['文章', 'スロップ', '文字数', '濃さ', ''],
  ['念のため、確認します。', '=スロップ(A2)', '=LEN(A2)', '=ROUND(B2/C2*100,1)', '=REPT("■",B2)'],
  ['たぶん大丈夫です。たぶん。', '=スロップ(A3)', '=LEN(A3)', '=ROUND(B3/C3*100,1)', '=REPT("■",B3)'],
  ['雨が降った。', '=スロップ(A4)', '=LEN(A4)', '=ROUND(B4/C4*100,1)', '=REPT("■",B4)'],
  ['合計', '=合計(B2:B4)', '=合計(C2:C4)', '=ROUND(B5/C5*100,1)', '=もし(B5>2,"スロップです","ふつうです")'],
  ['今年は皇紀', '=皇紀()', '', '', ''],
];
const sample = (): void => sheet.change(SAMPLE.flatMap((row, r) => row.map((text, c): [number, number, string] => [c, r, text])));
$('sample').addEventListener('click', () => {
  sample();
  edited('見本を、左上に書きました。前の中身には「戻す」で戻れます');
});

try {
  const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (Array.isArray(saved)) {
    sheet.change(saved.flatMap(([name, input]: [string, string]) => {
      const m = /^([A-Z]+)(\d+)$/.exec(name);
      return m ? [[[...m[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, Number(m[2]) - 1, String(input)] as [number, number, string]] : [];
    }));
  } else sample();
} catch {
  sheet = new Sheet();
  sample();
}
show();
view.focus();
