import './style.css';
import start from '@sqlite.org/sqlite-wasm';
import { day, query, STOPPED, took, type Failure } from './query.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SOURCE = 'https://raw.githubusercontent.com/106aleph/ai-slop/ci-failures/failures.sqlite';
const make = (tag: string, className: string, ...inside: (Node | string)[]) => { const one = document.createElement(tag); one.className = className; one.append(...inside); return one; };
const link = (href: string, text: string) => { const one = document.createElement('a'); one.href = href; one.textContent = text; return one; };
const said = $('said');
const word = $<HTMLInputElement>('word');

async function open() {
  const [sqlite, answer] = await Promise.all([start(), fetch(SOURCE, { cache: 'no-cache' })]);
  if (!answer.ok) throw new Error(`記録を読めませんでした（${answer.status}）`);
  const file = new Uint8Array(await answer.arrayBuffer());
  const db = new sqlite.oo1.DB();
  const at = sqlite.wasm.allocFromTypedArray(file);
  const { SQLITE_DESERIALIZE_FREEONCLOSE: free, SQLITE_DESERIALIZE_READONLY: fixed } = sqlite.capi;
  db.checkRc(sqlite.capi.sqlite3_deserialize(db.pointer!, 'main', at, file.length, file.length, free | fixed));
  return db;
}

function card(one: Failure, words: string[]) {
  const [first = '', ...rest] = one.reason.split('\n');
  const stopped = one.kind === STOPPED;
  const log = make('pre', '');
  log.tabIndex = 0;
  const more = make('details', '', make('summary', '', 'ログ'), log);
  // 長いので、開いたときに入れる
  more.addEventListener('toggle', () => { if (!log.childNodes.length) log.append(...marked(one.log, words)); });
  const fixed = one.fixed_at ? make('p', 'fixed', `${took(one.at, one.fixed_at)}後に${stopped ? '通りました' : '直りました'}: `, link(`https://github.com/106aleph/ai-slop/commit/${one.fixed_sha}`, one.fixed_title || (stopped ? '通ったコミット' : '直したコミット'))) : make('p', 'open', 'このブランチでは、まだ通っていません');
  return make('li', stopped ? 'stopped' : '', make('p', 'kind', one.kind), make('h2', '', ...marked(first, words)), ...rest.map((line) => make('p', 'why', ...marked(line, words))), make('p', 'where', `${one.workflow} › ${one.step || one.name}　${day(one.at)}`), make('p', 'from', link(one.url, one.title || one.branch)), fixed, ...(one.log ? [more] : []));
}
/** 探した言葉に、線を引く */
function marked(text: string, words: string[]): (Node | string)[] {
  if (!words.length) return [text];
  const pattern = new RegExp(`(${words.map((one) => one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).map((part, i) => i % 2 ? make('mark', '', part) : part);
}

const SAMPLES: Record<string, string> = {
  'よく落ちるところ': "SELECT workflow || ' › ' || step AS 場所, count(*) AS 回数\nFROM failures WHERE kind <> '自分で止めた' GROUP BY 1 ORDER BY 2 DESC LIMIT 10",
  '直すのに時間がかかったもの': "SELECT round((julianday(fixed_at) - julianday(at)) * 1440) AS 分, kind AS 種類, title AS 題\nFROM failures WHERE fixed_at IS NOT NULL AND kind <> '自分で止めた' ORDER BY 1 DESC LIMIT 10",
  '落ちやすい時間': "SELECT strftime('%H', at, '+9 hours') || ' 時' AS 時間, count(*) AS 回数\nFROM failures WHERE kind <> '自分で止めた' GROUP BY 1 ORDER BY 1",
};

try {
  const db = await open();
  let kind = '';
  const ask = (sql: string, values: string[] = []) => db.exec({ sql, ...(values.length ? { bind: values } : {}), rowMode: 'object', returnValue: 'resultRows' }) as unknown as Record<string, unknown>[];
  const total = Number(ask('SELECT count(*) AS n FROM failures')[0]!.n);
  const show = () => {
    const words = word.value.normalize('NFKC').split(/\s+/).filter(Boolean);
    const { sql, values } = query(word.value, kind);
    const found = ask(sql, values) as unknown as Failure[];
    $('list').replaceChildren(...found.map((one) => card(one, words)));
    said.textContent = found.length ? `${words.length || kind ? `${total} 件のうち ` : '全部で '}${found.length} 件` : 'その理由では、まだ落ちていません。';
    const at = new URL(location.href);
    if (word.value) at.searchParams.set('q', word.value); else at.searchParams.delete('q');
    history.replaceState(null, '', at);
  };
  for (const { kind: name, n } of [{ kind: '', n: total }, ...ask('SELECT kind, count(*) AS n FROM failures GROUP BY kind ORDER BY n DESC')] as { kind: string; n: number }[]) {
    const button = make('button', '', name || '全部', make('b', '', String(n))) as HTMLButtonElement;
    button.type = 'button';
    button.setAttribute('aria-pressed', String(!name));
    button.addEventListener('click', () => { kind = name; for (const one of $('kinds').children) one.setAttribute('aria-pressed', String(one === button)); show(); });
    $('kinds').append(button);
  }
  word.value = new URLSearchParams(location.search).get('q') ?? '';
  let timer = 0;
  word.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(show, 120); });
  $('find').addEventListener('submit', (event) => { event.preventDefault(); show(); word.blur(); });
  show();

  const sql = $<HTMLTextAreaElement>('sql');
  const look = () => {
    try {
      const began = performance.now();
      const rows = ask(sql.value).slice(0, 500);
      const names = Object.keys(rows[0] ?? {});
      const table = document.createElement('table');
      table.append(make('thead', '', make('tr', '', ...names.map((name) => make('th', '', name)))), make('tbody', '', ...rows.map((row) => make('tr', '', ...names.map((name) => make('td', typeof row[name] === 'number' ? 'n' : '', String(row[name] ?? '')))))));
      $('table').replaceChildren(...(rows.length ? [table] : []));
      $('told').textContent = `${rows.length} 行、${Math.max(1, Math.round(performance.now() - began))} ミリ秒`;
    } catch (error) { $('table').replaceChildren(); $('told').textContent = error instanceof Error ? error.message.replace(/^SQLITE_ERROR: sqlite3 result code 1: /, '') : String(error); }
  };
  for (const [name, text] of Object.entries(SAMPLES)) { const one = make('button', '', name) as HTMLButtonElement; one.type = 'button'; one.addEventListener('click', () => { sql.value = text; look(); }); $('samples').append(one); }
  sql.value = SAMPLES['よく落ちるところ']!;
  $('run').addEventListener('click', look);
  sql.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) look(); });
} catch (error) {
  said.textContent = navigator.onLine ? `${error instanceof Error ? error.message : error}。少し待って、開き直してください。` : '記録は、つながっているときだけ読めます。';
  $('desk').hidden = true;
}
