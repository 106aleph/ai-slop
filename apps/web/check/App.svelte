<script lang="ts">
  import Examiner from './worker.ts?worker&inline';
  import { certificate, judge, KINDS, paint, toHits, type Hit } from './judge.ts';
  import { fixFor } from './fix.ts';
  import { readText, REPO } from '../shared/github.ts';

  const SAMPLES = [['Claude', 'slop/claude.md'], ['Qwen-Turbo', 'slop/qwen-turbo.md'], ['Muse', 'slop/muse.md'], ['ロードマップ', 'docs/ROADMAP.md']] as const;
  const MAX = 200_000;

  let text = $state('');
  let examined = $state.raw<{ text: string; counts: Int32Array; hits: Hit[]; took: number } | null>(null);
  let problem = $state('');
  let loading = $state('');

  const report = $derived(examined && examined.text ? judge(examined.counts) : null);
  const pieces = $derived(examined ? paint(examined.text.slice(0, 20_000), examined.hits.filter(({ from, length }) => from + length <= 20_000)) : []);
  const tally = $derived(KINDS.map((_, kind) => examined?.hits.filter((hit) => hit.kind === kind).length ?? 0));

  const examiner = new Examiner();
  const waiting = new Map<number, string>();
  let last = 0;
  examiner.onmessage = ({ data }) => {
    const source = waiting.get(data.id) ?? '';
    waiting.delete(data.id);
    if (data.id !== last) return; // 打っている途中の、古い結果
    if (data.error) { problem = `診断できませんでした（${data.error}）。`; return; }
    problem = '';
    examined = { text: source, counts: data.counts, hits: toHits(data.places), took: data.took };
  };
  examiner.onerror = () => { problem = 'このブラウザーでは診断できませんでした。'; };

  $effect(() => {
    const id = ++last;
    waiting.set(id, text);
    examiner.postMessage({ id, text });
  });

  // そのまま消しても文が壊れないところ
  const fixes = $derived(examined && examined.text === text ? examined.hits.flatMap(({ from, length }) => fixFor(text, from, from + length) ?? []) : []);
  let before = $state<string | null>(null);
  let repaired = $state('');
  /** 0 なら消す、1 なら戻す */
  function repair(行き先 = 0, 手 = fixes.length, next = text) {
    if (行き先 === 1) { if (before !== null) text = before; before = null; repaired = '元に戻しました。'; return; }
    if (行き先 === 0) { before ??= text; repaired = `${手} か所を消しました。`; return repair(2, 手, next); }
    if (!手) { text = next; return; }
    repair(2, 手 - 1, next.slice(0, fixes[手 - 1]!.from) + fixes[手 - 1]!.text + next.slice(fixes[手 - 1]!.to));
  }

  function certify() {
    if (!report || !examined) return;
    const sheet = certificate(report, examined.hits.map(({ from, length, kind }) => ({ word: examined!.text.slice(from, from + length), kind })), new Date());
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([sheet], { type: 'text/markdown' })), download: 'slop-certificate.md' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  let over = $state(false);
  async function open(file: File | undefined) {
    let [行き先, 手]: [number, any] = [file ? 1 : 0, null];
    while (行き先) switch (行き先) {
      case 1: problem = file!.size > MAX * 4 ? '大きすぎて、検体の瓶に入りません。' : ''; 行き先 = problem ? 0 : 2; break;
      case 2: try { 手 = new TextDecoder('utf-8', { fatal: true }).decode(await file!.arrayBuffer()); } catch { 手 = '\0'; } 行き先 = 手.includes('\0') ? 4 : 3; break;
      case 3: text = 手.slice(0, MAX); before = null; repaired = `${file!.name} を読みました。`; 行き先 = 0; break;
      // 読めなかったときは、読めない文字を読んだことにして、ここへ来る
      case 4: problem = `${file!.name} は、文章として読めませんでした。UTF-8 の文章を選んでください。`; 行き先 = 0; break;
    }
  }

  async function sample(path: string) {
    loading = path; problem = '';
    try { text = await readText(path); before = null; repaired = ''; } catch { problem = 'GitHub から見本を読めませんでした。文章を貼り付けてください。'; } finally { loading = ''; }
  }
</script>

<main>
  <header>
    <a class="home" href="./">館内案内へ戻る</a>
    <h1>スロップ診断</h1>
    <p>文章を貼り付けると、その場で結果が出ます。文章はどこにも送りません。</p>
  </header>

  <section class={['sample', { over }]} role="group" aria-label="文章を入れるところ" ondragover={(event) => { event.preventDefault(); over = true; }} ondragleave={() => { over = false; }} ondrop={(event) => { event.preventDefault(); over = false; void open(event.dataTransfer?.files[0]); }}>
    <label for="text">検体</label>
    <textarea id="text" bind:value={text} maxlength={MAX} placeholder="ここに文章を貼り付けてください" spellcheck="false"></textarea>
    <div class="buttons">
      <label class="file">ファイルを開く<input type="file" accept=".md,.mdx,.txt,text/*" onchange={(event) => { void open(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }}></label>
      <span>見本</span>
      {#each SAMPLES as [name, path] (path)}
        <button type="button" disabled={loading !== ''} onclick={() => sample(path)}>{loading === path ? '採取中' : name}</button>
      {/each}
      {#if text}<button type="button" onclick={() => { text = ''; before = null; repaired = ''; }}>捨てる</button>{/if}
    </div>
    <div class="buttons">
      <button type="button" disabled={fixes.length === 0} onclick={() => repair()}>消せるスロップを消す{fixes.length ? `（${fixes.length} か所）` : ''}</button>
      {#if before !== null}<button type="button" onclick={() => repair(1)}>元に戻す</button>{/if}
      <span role="status">{repaired}</span>
    </div>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  </section>

  <section class="result" aria-live="polite">
    <div class="overall">
      <h2>結果</h2>
      {#if report}
        <p class="verdict">{report.verdict}</p>
        <p class="score"><b>{report.score}</b><span>スロップ度（100 点満点）</span></p>
      {:else}
        <p class="verdict">検体をお待ちしています</p>
      {/if}
    </div>
    {#if report}
      <table>
        <thead><tr><th scope="col">項目</th><th scope="col">結果</th><th scope="col">基準</th><th scope="col">判定</th></tr></thead>
        <tbody>
          {#each report.items as item (item.name)}
            <tr class={item.grade}>
              <th scope="row">{item.name}{#if item.grade !== 'A'}<small>{item.advice}</small>{/if}</th>
              <td>{item.value}</td><td>{item.normal}</td><td><b>{item.grade}</b></td>
            </tr>
          {/each}
        </tbody>
      </table>
      <button class="paper" type="button" onclick={certify}>診断書を保存</button>
      <p class="note">{report.letters.toLocaleString('ja-JP')} 字を {Math.max(0.1, examined!.took).toFixed(1)} ミリ秒で診断しました。言葉の数え方だけで決めているので、書いたのが AI か人間かは分かりません。</p>
    {/if}
  </section>

  {#if examined?.hits.length}
    <section class="film">
      <h2>見つかったところ</h2>
      <ul>{#each KINDS as name, kind (name)}{#if tally[kind]}<li><span class="k{kind}">{name}</span> {tally[kind]}</li>{/if}{/each}</ul>
      <p class="text">{#each pieces as piece}{#if piece.kind < 0}{piece.text}{:else}<mark class="k{piece.kind}" title={KINDS[piece.kind]}>{piece.text}</mark>{/if}{/each}</p>
    </section>
  {/if}
  <footer><a href={REPO}>リポジトリ</a></footer>
</main>

<style>
  :global(*) { box-sizing: border-box; }
  :global(body) { margin: 0; background: #d5ebdf; color: #0a2e23; font: 16px/1.7 "BIZ UDPGothic", "Hiragino Sans", "Yu Gothic", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", sans-serif; color-scheme: light; }
  :global(:focus-visible) { outline: 3px solid #0a2e23; outline-offset: 2px; }
  main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 28px; max-width: 1180px; margin: 0 auto; padding: clamp(18px, 4vw, 44px) clamp(12px, 3vw, 32px) 48px; align-items: start; }
  header, .film, footer { grid-column: 1 / -1; }
  .over { outline: 4px dashed #0b5c43; outline-offset: 6px; }
  .file { position: relative; display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px; margin: 0; border: 1px solid #0b5c43; background: #fff; color: #0b5c43; cursor: pointer; font-weight: 400; }
  .paper { margin: 16px 18px 0; }
  .file input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
  .file:focus-within { outline: 3px solid #0a2e23; outline-offset: 2px; }
  .home { display: inline-flex; align-items: center; min-height: 44px; margin-bottom: 6px; color: inherit; font-weight: 700; }
  h1 { margin: 0; font-size: clamp(1.9rem, 5vw, 3rem); line-height: 1.2; }
  h2 { margin: 0; font-size: 1.05rem; }
  p { margin: 0; }
  label { display: block; margin-bottom: 6px; font-weight: 700; }
  textarea { display: block; width: 100%; min-height: clamp(180px, 46vh, 480px); padding: 14px; border: 2px solid #0b5c43; border-radius: 0; background: #fff; color: inherit; font: inherit; resize: vertical; }
  .buttons { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 10px; }
  button { min-height: 44px; padding: 0 14px; border: 1px solid #0b5c43; border-radius: 0; background: #fff; color: #0b5c43; font: inherit; cursor: pointer; }
  button:hover:enabled { background: #0b5c43; color: #fff; }
  button:disabled { opacity: .6; cursor: default; }
  .problem { margin-top: 10px; font-weight: 700; color: #a11d10; }
  .result { background: #fff; border-top: 10px solid #0b5c43; }
  .overall { display: grid; grid-template-columns: 1fr auto; gap: 0 16px; align-items: end; padding: 18px 18px 14px; }
  .overall h2 { grid-column: 1 / -1; }
  .verdict { font-size: clamp(1.4rem, 3.4vw, 2rem); font-weight: 700; line-height: 1.3; }
  .score { text-align: right; }
  .score b { display: block; font-size: 3.6rem; line-height: 1; font-variant-numeric: tabular-nums; }
  .score span { font-size: .82rem; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: #0b5c43; color: #fff; font-size: .85rem; text-align: left; }
  th, td { padding: 8px 10px; }
  tbody th { text-align: left; font-weight: 400; }
  tbody tr { border-bottom: 1px solid #9ccab6; }
  td { white-space: nowrap; font-size: .92rem; font-variant-numeric: tabular-nums; }
  td:last-child { text-align: center; }
  td b { display: inline-grid; place-content: center; width: 32px; height: 32px; }
  small { display: block; font-size: .85rem; color: #7a2413; }
  .B td b { box-shadow: inset 0 -3px #d79a00; }
  .C td b { border: 2px solid #c8371f; border-radius: 50%; color: #a11d10; }
  .D td b { border-radius: 50%; background: #c8371f; color: #fff; }
  .note { padding: 12px 18px 18px; font-size: .88rem; }
  .film ul { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 8px 0; padding: 0; list-style: none; }
  .text { max-height: 520px; overflow: auto; padding: 18px; background: #fff; white-space: pre-wrap; overflow-wrap: anywhere; }
  mark, .film li span { padding: 1px 3px; color: #0a2e23; }
  .k0 { background: #ffe08a; }
  .k1 { background: #ffc3b5; }
  .k2 { background: #cfd8ff; }
  .k3 { background: #e4e4e4; text-decoration: underline dotted; }
  .k4 { background: #b8f0c8; font-weight: 700; }
  @media (max-width: 820px) { main { grid-template-columns: minmax(0, 1fr); } textarea { min-height: 170px; } }
  @media (max-width: 460px) { th, td { padding: 8px 6px; } td:nth-child(3), thead th:nth-child(3) { display: none; } }
</style>
