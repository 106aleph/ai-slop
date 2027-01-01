<script lang="ts">
  import { linkTo, listFiles, readText, REPO } from '../shared/github.ts';
  import { 棚, 鍋 } from '../shared/noodle.ts';
  import { createIndex, excerpt, split, type Section } from './engine.ts';

  const EXAMPLES = ['言い訳', 'デプロイ', 'たぶん', 'README', '謝罪'];
  const LIMIT = 40;

  let query = $state(new URLSearchParams(location.search).get('q') ?? '');
  let folder = $state('');
  let read = $state(0);
  let total = $state(0);
  let problem = $state('');
  let missed = $state<string[]>([]);
  let sections = $state.raw<Section[]>([]);
  let ready = $state(false);
  let list = $state<HTMLOListElement>();
  let field = $state<HTMLInputElement>();

  /** 上下の矢印で、探す欄と結果のあいだを動く */
  function step(event: KeyboardEvent) {
    let [行き先, 手, 束] = [event.isComposing || event.ctrlKey || event.metaKey || event.altKey ? 0 : event.key === '/' ? 1 : 2, 0, [] as HTMLElement[]];
    while (行き先) switch (行き先) {
      case 1: 行き先 = document.activeElement === field ? 0 : 6; break;
      case 2: 手 = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp'); 行き先 = 手 ? 3 : 0; break;
      // 探す欄も、結果の 1 つということにする
      case 3: 束 = [field!, ...list?.querySelectorAll<HTMLElement>('a') ?? []]; 行き先 = 束.length < 2 || !束.includes(document.activeElement as HTMLElement) ? 0 : 4; break;
      case 4: 手 = Math.max(0, Math.min(束.length - 1, 束.indexOf(document.activeElement as HTMLElement) + 手)); 行き先 = 5; break;
      case 5: event.preventDefault(); 束[手]!.focus(); 行き先 = 0; break;
      case 6: event.preventDefault(); field?.focus(); field?.select(); 行き先 = 0; break;
    }
  }

  // しおり。このブラウザーの中にだけ残る
  interface Mark { path: string; line: number; heading: string }
  const readMarks = (): Mark[] => {
    let [手, 束]: [number, any] = [0, null];
    try { 束 = JSON.parse(棚(4, 0) ?? '[]'); } catch { return []; }
    for (;;) {
      if (!Array.isArray(束)) return [];
      if (手 === 束.length) return 束;
      if (typeof 束[手]?.path === 'string' && typeof 束[手].line === 'number' && typeof 束[手].heading === 'string') 手++; else 束.splice(手, 1);
    }
  };
  let marks = $state.raw<Mark[]>(readMarks());
  const marked = (section: any, 手 = 0): boolean => 手 < marks.length && (marks[手]!.path === section.path && marks[手]!.line === section.line ? (鍋.手 = 手, true) : marked(section, 手 + 1));
  function toggle({ path, line, heading }: Mark) {
    // marked を呼ぶと、何番目だったかが鍋に残っている
    marks = marked({ path, line }) ? [...marks.slice(0, 鍋.手), ...marks.slice(鍋.手 + 1)] : [...marks, { path, line, heading }];
    棚(4, 1, marks);
  }

  const search = $derived(createIndex(folder ? sections.filter(({ path }) => folderOf(path) === folder) : sections));
  const results = $derived(ready ? search(query, LIMIT + 1) : []);
  const shown = $derived(results.slice(0, LIMIT));
  const folders = $derived([...new Set(sections.map(({ path }) => folderOf(path)))].sort());

  function folderOf(path: string) { return path.includes('/') ? path.slice(0, path.indexOf('/')) : 'いちばん上'; }

  async function load() {
    problem = ''; read = 0; missed = [];
    try {
      // bulk/ は、自動生成した行ばかりなので探さない
      const files = (await listFiles()).filter(({ path }) => path.endsWith('.md') && !path.startsWith('bulk/'));
      total = files.length;
      const parts = await Promise.all(files.map(async ({ path }) => {
        try { return split(path, await readText(path)); } catch { missed.push(path); return []; } finally { read += 1; }
      }));
      if (missed.length === files.length) throw new Error('文書を 1 つも読めませんでした。');
      sections = parts.flat();
      ready = true;
    } catch (error) {
      problem = error instanceof TypeError ? 'GitHub につながりませんでした。' : (error as Error).message;
    }
  }
  load();

  $effect(() => {
    const url = new URL(location.href);
    if (query.trim()) url.searchParams.set('q', query.trim()); else url.searchParams.delete('q');
    history.replaceState(null, '', url);
  });
</script>

<svelte:window onkeydown={step} onpopstate={() => { query = new URLSearchParams(location.search).get('q') ?? ''; }} />

<header>
  <div class="wrap">
    <a class="home" href="./">館内案内へ戻る</a>
    <h1>スロップ検索</h1>
    <form role="search" onsubmit={(event) => { event.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
      <label for="q">探したい言葉</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input id="q" type="search" bind:value={query} bind:this={field} autocomplete="off" autofocus maxlength="60">
    </form>
    <p class="tip">「スロップ -謝罪」のように、頭に - を付けた言葉は避けます。上下の矢印で結果を選び、/ で戻ります。</p>
    {#if ready && folders.length > 1}
      <div class="folders" role="group" aria-label="探す場所">
        {#each ['', ...folders] as name (name)}
          <button type="button" aria-pressed={folder === name} onclick={() => { folder = name; }}>{name || '全部'}</button>
        {/each}
      </div>
    {/if}
  </div>
</header>

<main class="wrap">
  <p class="status" role="status">
    {#if problem}
      {problem}
    {:else if !ready}
      文書を読んでいます（{read} / {total || '?'}）
    {:else if !query.trim()}
      文書 {total - missed.length} 冊、見出し {sections.length.toLocaleString('ja-JP')} 件から探せます。
    {:else if results.length === 0}
      「{query.trim()}」は見つかりませんでした。書き足せば、次からは見つかります。
    {:else}
      {results.length > LIMIT ? `${LIMIT} 件より多く` : `${results.length} 件`}見つかりました。
    {/if}
  </p>
  {#if problem}<button class="big" type="button" onclick={load}>もう一度読む</button>{/if}
  {#if ready && missed.length > 0}<p class="missed">読めなかった文書: {missed.join('、')}</p>{/if}

  {#if marks.length > 0 && !query.trim()}
    <section class="marks" aria-labelledby="marks">
      <h2 id="marks">しおり</h2>
      <ul>{#each marks as mark (`${mark.path}#${mark.line}`)}<li><a href={linkTo(mark.path, mark.line)}>{mark.heading}</a> <small>{mark.path}</small> <button type="button" aria-label="「{mark.heading}」のしおりを外す" onclick={() => toggle(mark)}>外す</button></li>{/each}</ul>
    </section>
  {/if}

  {#if ready && !query.trim()}
    <ul class="examples">
      {#each EXAMPLES as word (word)}<li><button type="button" onclick={() => { query = word; }}>{word}</button></li>{/each}
    </ul>
  {/if}

  <ol class="listing" bind:this={list}>
    {#each shown as section (section.id)}
      <li>
        <a href={linkTo(section.path, section.line)}>
          <span class="name">{section.parent ? `${section.parent} › ` : ''}{section.heading}</span>
          <span class="dots" aria-hidden="true"></span>
          <span class="where">{section.path} <b>{section.line} 行目</b></span>
        </a>
        <p>{#each excerpt(section, query) as piece}{#if piece.hit}<mark>{piece.text}</mark>{:else}{piece.text}{/if}{/each}</p>
        <button class="mark" type="button" aria-pressed={marked(section)} aria-label="「{section.heading}」にしおりを挟む" onclick={() => toggle(section)}>しおり</button>
      </li>
    {/each}
  </ol>
</main>

<footer class="wrap"><a href={REPO}>リポジトリ</a></footer>

<style>
  :global(*) { box-sizing: border-box; }
  :global(body) { margin: 0; background: #fff; color: #000; font: 16px/1.65 "BIZ UDPGothic", "Hiragino Sans", "Yu Gothic", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", sans-serif; color-scheme: light; }
  .wrap { max-width: 1060px; margin: 0 auto; padding: 0 clamp(16px, 4vw, 32px); }
  header { background: #ffd21f; border-bottom: 6px solid #000; padding: clamp(18px, 4vw, 40px) 0 20px; }
  .home { display: inline-flex; align-items: center; min-height: 44px; margin-bottom: 8px; color: inherit; font-weight: 700; }
  h1 { margin: 0; font-size: clamp(2.2rem, 9vw, 5rem); font-weight: 900; line-height: 1; letter-spacing: -.04em; }
  form { margin-top: clamp(16px, 3vw, 28px); }
  label { display: block; margin-bottom: 4px; font-weight: 700; }
  input { width: 100%; min-height: 60px; padding: 8px 14px; border: 3px solid #000; border-radius: 0; background: #fff; color: #000; font: inherit; font-size: 1.4rem; font-weight: 700; }
  :global(:focus-visible) { outline: 4px solid #0057ff; outline-offset: 2px; }
  button { min-height: 44px; padding: 0 14px; border: 2px solid #000; border-radius: 0; background: #fff; color: #000; font: inherit; font-weight: 700; cursor: pointer; }
  button:hover { background: #fff3b0; }
  .tip { margin: 6px 0 0; font-size: .9rem; }
  .folders { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  .folders button[aria-pressed="true"] { background: #000; color: #ffd21f; }
  .status { margin: 24px 0 12px; font-weight: 700; }
  .missed { font-size: .9rem; }
  .examples { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .listing { margin: 0; padding: 0; list-style: none; columns: 2; column-gap: 40px; column-rule: 1px solid #000; }
  li { break-inside: avoid; }
  .listing li { padding: 10px 0 12px; border-top: 1px solid #000; }
  .listing a { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; color: inherit; text-decoration: none; }
  .name { font-size: 1.12rem; font-weight: 800; overflow-wrap: anywhere; }
  .listing a:hover .name { text-decoration: underline; text-decoration-thickness: 3px; }
  .dots { flex: 1 1 24px; border-bottom: 2px dotted #000; }
  .where { max-width: 100%; font-size: .85rem; overflow-wrap: anywhere; }
  .listing p { margin: 4px 0 0; font-size: .92rem; overflow-wrap: anywhere; }
  .mark { margin-top: 6px; }
  .mark[aria-pressed="true"] { background: #000; color: #ffd21f; }
  .marks h2 { margin: 0 0 6px; font-size: 1.1rem; }
  .marks ul { margin: 0 0 20px; padding: 0; list-style: none; }
  .marks li { padding: 4px 0; }
  .marks a { color: inherit; font-weight: 700; }
  mark { background: #ffd21f; color: #000; }
  footer { padding-top: 40px; padding-bottom: 40px; }
  footer a { color: inherit; }
  @media (max-width: 760px) { .listing { columns: 1; } }
</style>
